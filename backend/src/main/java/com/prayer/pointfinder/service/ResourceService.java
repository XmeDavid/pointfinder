package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.CreateResourceRequest;
import com.prayer.pointfinder.dto.request.UpdateResourceRequest;
import com.prayer.pointfinder.dto.response.ResourceResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.exception.ForbiddenException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.ResourceFolderRepository;
import com.prayer.pointfinder.repository.ResourceRepository;
import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

@Service
@Slf4j
@RequiredArgsConstructor
public class ResourceService {

    private final ResourceRepository resourceRepository;
    private final ResourceFolderRepository resourceFolderRepository;
    private final ObjectStorageService objectStorageService;
    private final OrganizationService organizationService;
    private final GameAccessService gameAccessService;
    private final QuotaService quotaService;
    private final GameEventBroadcaster broadcaster;

    private static final String DOC_CONTENT_TYPE = "application/vnd.pointfinder.doc";

    // --- Org resources ---

    @Transactional(readOnly = true)
    public List<ResourceResponse> listOrgResources(UUID orgId, UUID folderId, String search) {
        organizationService.ensureCurrentUserIsMember(orgId);
        List<Resource> resources;
        if (search != null && !search.isBlank()) {
            resources = resourceRepository.findByOrganizationIdAndGameIdIsNullAndNameContainingIgnoreCase(orgId, search.trim());
        } else if (folderId != null) {
            resources = resourceRepository.findByOrganizationIdAndGameIdIsNullAndFolderId(orgId, folderId);
        } else {
            resources = resourceRepository.findByOrganizationIdAndGameIdIsNull(orgId);
        }
        return resources.stream().map(this::toResponse).toList();
    }

    @Transactional
    public ResourceResponse createOrgResource(UUID orgId, CreateResourceRequest request, MultipartFile file) {
        Organization org = organizationService.findOrgOrThrow(orgId);
        organizationService.ensureCurrentUserHasPermission(orgId, OrgPermission.MANAGE_RESOURCES);
        User currentUser = SecurityUtils.getCurrentUser();

        ResourceType type = parseType(request.getType());
        ResourceFolder folder = ResourceScope.of(org, null).resolveFolder(resourceFolderRepository, request.getFolderId());

        Resource resource = Resource.builder()
                .organization(org)
                .type(type)
                .name(request.getName())
                .sharedWithPlayers(request.getSharedWithPlayers() != null ? request.getSharedWithPlayers() : false)
                .createdBy(currentUser)
                .folder(folder)
                .build();

        if (type == ResourceType.document) {
            String content = request.getContent() != null ? request.getContent() : "";
            resource.setContent(content);
            resource.setContentType(DOC_CONTENT_TYPE);
            resource.setSizeBytes((long) content.getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
        } else {
            validateFileProvided(file);
            quotaService.enforceOrgFileSizeLimit(org, file.getSize());
            enforceOrgStorageQuota(org, file.getSize());
            // content_type is NOT NULL, and Hibernate checks that when the row
            // is saved rather than when it reaches the database — so it has to
            // be set before the save that mints the id the S3 key needs.
            resource.setContentType(resolveContentType(file));
            resource.setSizeBytes(file.getSize());
            resource = resourceRepository.save(resource); // need ID for S3 key
            String s3Key = buildS3Key(orgId.toString(), resource.getId(), file.getOriginalFilename());
            uploadToS3(s3Key, file);
            resource.setS3Key(s3Key);
        }

        resource = resourceRepository.save(resource);
        log.info("[RESOURCE] operation=createOrgResource orgId={} resourceId={} type={} operator={}",
                orgId, resource.getId(), type, currentUser.getId());
        return toResponse(resource);
    }

    // --- Game resources ---

    @Transactional(readOnly = true)
    public List<ResourceResponse> listGameResources(UUID gameId, UUID folderId, String search) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        List<Resource> resources;
        if (search != null && !search.isBlank()) {
            resources = resourceRepository.findByGameIdAndNameContainingIgnoreCase(gameId, search.trim());
        } else if (folderId != null) {
            resources = resourceRepository.findByGameIdAndFolderId(gameId, folderId);
        } else {
            resources = resourceRepository.findByGameId(gameId);
        }
        return resources.stream().map(this::toResponse).toList();
    }

    @Transactional
    public ResourceResponse createGameResource(UUID gameId, CreateResourceRequest request, MultipartFile file) {
        Game game = gameAccessService.getAccessibleGame(gameId);
        User currentUser = SecurityUtils.getCurrentUser();

        ResourceType type = parseType(request.getType());
        ResourceFolder folder = ResourceScope.of(null, game).resolveFolder(resourceFolderRepository, request.getFolderId());

        Resource resource = Resource.builder()
                .game(game)
                .type(type)
                .name(request.getName())
                .sharedWithPlayers(request.getSharedWithPlayers() != null ? request.getSharedWithPlayers() : false)
                .createdBy(currentUser)
                .folder(folder)
                .build();

        if (type == ResourceType.document) {
            String content = request.getContent() != null ? request.getContent() : "";
            resource.setContent(content);
            resource.setContentType(DOC_CONTENT_TYPE);
            resource.setSizeBytes((long) content.getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
        } else {
            validateFileProvided(file);
            quotaService.enforceFileSizeLimit(game, file.getSize());
            enforceGameStorageQuota(game, file.getSize());
            // As above: content_type must be set before the row is saved.
            resource.setContentType(resolveContentType(file));
            resource.setSizeBytes(file.getSize());
            resource = resourceRepository.save(resource);
            String ownerId = game.getOrganization() != null
                    ? game.getOrganization().getId().toString()
                    : currentUser.getId().toString();
            String s3Key = buildS3Key(ownerId, resource.getId(), file.getOriginalFilename());
            uploadToS3(s3Key, file);
            resource.setS3Key(s3Key);
        }

        resource = resourceRepository.save(resource);
        log.info("[RESOURCE] operation=createGameResource gameId={} resourceId={} type={} operator={}",
                gameId, resource.getId(), type, currentUser.getId());
        signalGame(resource.getGame(), "created");
        return toResponse(resource);
    }

    // --- Single resource ---

    @Transactional(readOnly = true)
    public ResourceResponse getResource(UUID resourceId) {
        Resource resource = findAuthorizedResource(resourceId, ResourceScope.Access.READ);
        return toResponse(resource);
    }

    @Transactional
    public ResourceResponse updateResource(UUID resourceId, UpdateResourceRequest request) {
        Resource resource = findAuthorizedResource(resourceId, ResourceScope.Access.WRITE);
        User currentUser = SecurityUtils.getCurrentUser();

        if (request.getFolderId() != null) {
            resource.setFolder(ResourceScope.of(resource.getOrganization(), resource.getGame())
                    .resolveFolder(resourceFolderRepository, request.getFolderId()));
        }
        if (request.getName() != null) {
            resource.setName(request.getName());
        }
        if (request.getSharedWithPlayers() != null) {
            resource.setSharedWithPlayers(request.getSharedWithPlayers());
        }
        if (request.getContent() != null && resource.getType() == ResourceType.document) {
            resource.setContent(request.getContent());
            resource.setSizeBytes((long) request.getContent().getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
        }

        resource = resourceRepository.save(resource);
        log.info("[RESOURCE] operation=updateResource resourceId={} operator={}", resourceId, currentUser.getId());
        signalGame(resource.getGame(), "updated");
        return toResponse(resource);
    }

    @Transactional
    public void deleteResource(UUID resourceId) {
        Resource resource = findAuthorizedResource(resourceId, ResourceScope.Access.WRITE);
        User currentUser = SecurityUtils.getCurrentUser();

        if (resource.getS3Key() != null && objectStorageService.isEnabled()) {
            try {
                objectStorageService.delete(resource.getS3Key());
            } catch (Exception e) {
                log.warn("[RESOURCE] S3 delete failed for key={}: {}", resource.getS3Key(), e.getMessage());
            }
        }

        Game game = resource.getGame();
        resourceRepository.delete(resource);
        log.info("[RESOURCE] operation=deleteResource resourceId={} operator={}", resourceId, currentUser.getId());
        signalGame(game, "deleted");
    }

    @Transactional(readOnly = true)
    public String getDownloadUrl(UUID resourceId) {
        Resource resource = findAuthorizedResource(resourceId, ResourceScope.Access.READ);
        if (resource.getType() != ResourceType.file || resource.getS3Key() == null) {
            throw new BadRequestException("Resource is not a file or has no S3 key");
        }
        if (!objectStorageService.isEnabled()) {
            throw new BadRequestException("Object storage is not configured");
        }
        return objectStorageService.generatePresignedUrl(resource.getS3Key());
    }

    // --- Helpers ---

    private Resource findAuthorizedResource(UUID resourceId, ResourceScope.Access access) {
        Resource resource = resourceRepository.findById(resourceId)
                .orElseThrow(() -> new ResourceNotFoundException("Resource", resourceId));
        if (resource.getOrganization() != null || resource.getGame() != null) {
            ResourceScope.of(resource.getOrganization(), resource.getGame()).authorize(access, organizationService, gameAccessService);
        } else {
            // personal resource — only creator or admin can access
            User currentUser = SecurityUtils.getCurrentUser();
            if (currentUser.getRole() != UserRole.admin &&
                    !currentUser.getId().equals(resource.getCreatedBy().getId())) {
                throw new ForbiddenException("You do not have access to this resource");
            }
        }
        return resource;
    }

    private ResourceType parseType(String type) {
        try {
            return ResourceType.valueOf(type);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("Invalid resource type: " + type);
        }
    }

    private void validateFileProvided(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("A file must be provided for resource type 'file'");
        }
        if (!objectStorageService.isEnabled()) {
            throw new BadRequestException("Object storage is not configured — cannot upload files");
        }
    }

    /**
     * Storage limits bound real bytes in object storage rather than a product
     * feature, so — like the org member limit — they are enforced in every
     * deployment, not behind {@code app.quota.enforcement-enabled}. They carry
     * a code now so a client can tell a full workspace from a bad request.
     *
     * <p>The limit comes back as a {@code Long} because a club deal may agree
     * unlimited storage, which the override map spells as an explicit
     * {@code null}.
     */
    private void enforceOrgStorageQuota(Organization org, long uploadSize) {
        Long maxBytes = quotaService.getMaxResourceStorageBytes(org);
        // Null is an explicit "unlimited" override, exactly as it is for the
        // file-size limit and on the admin form; a non-positive default is the
        // tier that has no storage product at all.
        if (maxBytes == null || maxBytes <= 0) return;
        long used = resourceRepository.sumSizeBytesByOrganizationId(org.getId());
        if (used + uploadSize > maxBytes) {
            throw new BadRequestException("Organization storage quota exceeded",
                    ErrorCode.QUOTA_RESOURCE_STORAGE_EXCEEDED);
        }
    }

    private void enforceGameStorageQuota(Game game, long uploadSize) {
        User currentUser = SecurityUtils.getCurrentUser();
        if (game.getOrganization() != null) {
            enforceOrgStorageQuota(game.getOrganization(), uploadSize);
        } else {
            Long maxBytes = quotaService.getMaxPersonalResourceStorageBytes(currentUser);
            if (maxBytes == null || maxBytes <= 0) return;
            long used = resourceRepository.sumSizeBytesByCreatedByIdAndOrganizationIsNull(currentUser.getId());
            if (used + uploadSize > maxBytes) {
                throw new BadRequestException("Personal storage quota exceeded",
                        ErrorCode.QUOTA_RESOURCE_STORAGE_EXCEEDED);
            }
        }
    }

    /** What the browser said the file is, or the safe default when it said nothing. */
    private String resolveContentType(org.springframework.web.multipart.MultipartFile file) {
        return file.getContentType() != null ? file.getContentType() : "application/octet-stream";
    }

    private String buildS3Key(String ownerId, UUID resourceId, String originalFilename) {
        String filename = originalFilename != null ? originalFilename : "upload";
        return "resources/" + ownerId + "/" + resourceId + "/" + filename;
    }

    private void uploadToS3(String s3Key, MultipartFile file) {
        try {
            objectStorageService.upload(s3Key, file.getBytes(), file.getContentType() != null ? file.getContentType() : "application/octet-stream");
        } catch (IOException e) {
            throw new BadRequestException("Failed to read uploaded file: " + e.getMessage());
        }
    }

    /**
     * OW-08: a game's documents changed, so players' lists and open documents
     * refresh. The signal carries no resource data; each client refetches
     * through its own authorized endpoint, and it is sent after commit.
     * Organization library resources are not delivered to players yet.
     */
    private void signalGame(Game game, String action) {
        if (game != null) broadcaster.broadcastGameConfig(game.getId(), "resources", action);
    }

    ResourceResponse toResponse(Resource r) {
        String downloadUrl = null;
        if (r.getType() == ResourceType.file && r.getS3Key() != null && objectStorageService.isEnabled()) {
            try {
                downloadUrl = objectStorageService.generatePresignedUrl(r.getS3Key());
            } catch (Exception e) {
                log.warn("[RESOURCE] Failed to generate presigned URL for resource {}: {}", r.getId(), e.getMessage());
            }
        }
        return new ResourceResponse(
                r.getId(),
                r.getOrganization() != null ? r.getOrganization().getId() : null,
                r.getGame() != null ? r.getGame().getId() : null,
                r.getFolder() != null ? r.getFolder().getId() : null,
                r.getType(),
                r.getName(),
                r.getContentType(),
                r.getType() == ResourceType.document ? r.getContent() : null,
                r.getSizeBytes(),
                r.getSharedWithPlayers(),
                downloadUrl,
                r.getCreatedBy().getId(),
                r.getCreatedBy().getName(),
                r.getCreatedAt(),
                r.getUpdatedAt()
        );
    }
}
