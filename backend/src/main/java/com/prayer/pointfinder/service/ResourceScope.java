package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ForbiddenException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.ResourceFolderRepository;

import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

record ResourceScope(UUID organizationId, UUID gameId) {
    enum Access { READ, WRITE }

    static ResourceScope of(Organization organization, Game game) {
        return new ResourceScope(organization == null ? null : organization.getId(), game == null ? null : game.getId());
    }

    void authorize(Access access, OrganizationService organizations, GameAccessService games) {
        if (organizationId != null && gameId == null) {
            if (access == Access.WRITE) {
                organizations.ensureCurrentUserHasPermission(organizationId, OrgPermission.MANAGE_RESOURCES);
            } else {
                organizations.ensureCurrentUserIsMember(organizationId);
            }
        } else if (gameId != null && organizationId == null) {
            games.ensureCurrentUserCanAccessGame(gameId);
        } else {
            throw new ForbiddenException("Resource workspace is not available");
        }
    }

    ResourceFolder resolveFolder(ResourceFolderRepository folders, UUID folderId) {
        if (folderId == null) return null;
        return folders.findById(folderId)
                .filter(folder -> (organizationId == null) != (gameId == null)
                        && equals(of(folder.getOrganization(), folder.getGame())))
                .orElseThrow(() -> new ResourceNotFoundException("ResourceFolder", folderId));
    }

    ResourceFolder resolveParent(ResourceFolderRepository folders, UUID parentId, UUID movingId) {
        ResourceFolder parent = resolveFolder(folders, parentId);
        Set<UUID> seen = new HashSet<>();
        if (movingId != null) seen.add(movingId);
        for (ResourceFolder ancestor = parent; ancestor != null; ancestor = ancestor.getParent()) {
            if (!equals(of(ancestor.getOrganization(), ancestor.getGame()))) {
                throw new ResourceNotFoundException("ResourceFolder", parentId);
            }
            if (!seen.add(ancestor.getId())) {
                throw new BadRequestException("Folder hierarchy cannot contain a cycle");
            }
        }
        return parent;
    }
}
