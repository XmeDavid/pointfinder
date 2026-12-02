package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.CreateFolderRequest;
import com.prayer.pointfinder.dto.request.UpdateFolderRequest;
import com.prayer.pointfinder.dto.response.ResourceFolderResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.ResourceFolderRepository;
import com.prayer.pointfinder.repository.ResourceRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@Slf4j
@RequiredArgsConstructor
public class ResourceFolderService {

    private final ResourceFolderRepository resourceFolderRepository;
    private final ResourceRepository resourceRepository;
    private final OrganizationService organizationService;
    private final GameAccessService gameAccessService;

    // --- Org folders ---

    @Transactional(readOnly = true)
    public List<ResourceFolderResponse> listOrgFolders(UUID orgId) {
        organizationService.ensureCurrentUserIsMember(orgId);
        return resourceFolderRepository.findByOrganizationIdAndGameIdIsNull(orgId)
                .stream().map(this::toResponse).toList();
    }

    @Transactional
    public ResourceFolderResponse createOrgFolder(UUID orgId, CreateFolderRequest request) {
        Organization org = organizationService.findOrgOrThrow(orgId);
        organizationService.ensureCurrentUserHasPermission(orgId, OrgPermission.MANAGE_RESOURCES);

        ResourceFolder parent = ResourceScope.of(org, null).resolveParent(resourceFolderRepository, request.getParentId(), null);

        ResourceFolder folder = ResourceFolder.builder()
                .organization(org)
                .name(request.getName())
                .parent(parent)
                .build();

        folder = resourceFolderRepository.save(folder);
        log.info("[FOLDER] operation=createOrgFolder orgId={} folderId={}", orgId, folder.getId());
        return toResponse(folder);
    }

    // --- Game folders ---

    @Transactional(readOnly = true)
    public List<ResourceFolderResponse> listGameFolders(UUID gameId) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        return resourceFolderRepository.findByGameId(gameId)
                .stream().map(this::toResponse).toList();
    }

    @Transactional
    public ResourceFolderResponse createGameFolder(UUID gameId, CreateFolderRequest request) {
        Game game = gameAccessService.getAccessibleGame(gameId);

        ResourceFolder parent = ResourceScope.of(null, game).resolveParent(resourceFolderRepository, request.getParentId(), null);

        ResourceFolder folder = ResourceFolder.builder()
                .game(game)
                .name(request.getName())
                .parent(parent)
                .build();

        folder = resourceFolderRepository.save(folder);
        log.info("[FOLDER] operation=createGameFolder gameId={} folderId={}", gameId, folder.getId());
        return toResponse(folder);
    }

    // --- Update / delete ---

    @Transactional(isolation = Isolation.SERIALIZABLE)
    public ResourceFolderResponse updateFolder(UUID folderId, UpdateFolderRequest request) {
        ResourceFolder folder = findWritableFolder(folderId);

        if (request.getParentId() != null) {
            folder.setParent(ResourceScope.of(folder.getOrganization(), folder.getGame())
                    .resolveParent(resourceFolderRepository, request.getParentId(), folderId));
        }

        if (request.getName() != null) {
            folder.setName(request.getName());
        }

        folder = resourceFolderRepository.save(folder);
        log.info("[FOLDER] operation=updateFolder folderId={}", folderId);
        return toResponse(folder);
    }

    @Transactional
    public void deleteFolder(UUID folderId) {
        ResourceFolder folder = findWritableFolder(folderId);

        if (resourceFolderRepository.existsByParentId(folderId)) {
            throw new BadRequestException("Cannot delete folder that contains subfolders");
        }

        ResourceScope scope = ResourceScope.of(folder.getOrganization(), folder.getGame());
        List<Resource> contained = resourceRepository.findByFolderId(folderId);
        if (contained.stream().anyMatch(resource -> !scope.equals(ResourceScope.of(resource.getOrganization(), resource.getGame())))) {
            throw new BadRequestException("Cannot delete folder containing resources from another workspace");
        }

        for (Resource r : contained) {
            r.setFolder(null);
            resourceRepository.save(r);
        }

        resourceFolderRepository.delete(folder);
        log.info("[FOLDER] operation=deleteFolder folderId={} movedResources={}", folderId, contained.size());
    }

    // --- Helpers ---

    private ResourceFolder findWritableFolder(UUID folderId) {
        ResourceFolder folder = resourceFolderRepository.findByIdForUpdate(folderId)
                .orElseThrow(() -> new ResourceNotFoundException("ResourceFolder", folderId));
        ResourceScope.of(folder.getOrganization(), folder.getGame())
                .authorize(ResourceScope.Access.WRITE, organizationService, gameAccessService);
        return folder;
    }

    private ResourceFolderResponse toResponse(ResourceFolder f) {
        return new ResourceFolderResponse(
                f.getId(),
                f.getOrganization() != null ? f.getOrganization().getId() : null,
                f.getGame() != null ? f.getGame().getId() : null,
                f.getParent() != null ? f.getParent().getId() : null,
                f.getName(),
                f.getCreatedAt()
        );
    }
}
