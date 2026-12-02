package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.*;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ForbiddenException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.ResourceFolderRepository;
import com.prayer.pointfinder.repository.ResourceRepository;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ResourceWriteAccessTest {
    @Mock ResourceRepository resources;
    @Mock ResourceFolderRepository folders;
    @Mock OrganizationService organizations;
    @Mock GameAccessService games;
    @Mock ObjectStorageService storage;
    @Mock GameEventBroadcaster broadcaster;
    @InjectMocks ResourceService resourceService;
    @InjectMocks ResourceFolderService folderService;

    private final User operator = User.builder().id(UUID.randomUUID()).role(UserRole.operator).build();
    private final Organization org = Organization.builder().id(UUID.randomUUID()).build();
    private final Organization otherOrg = Organization.builder().id(UUID.randomUUID()).build();

    @BeforeEach
    void signIn() {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(operator, null, List.of()));
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    private ResourceFolder folder(Organization owner) {
        ResourceFolder folder = ResourceFolder.builder().id(UUID.randomUUID()).organization(owner).name("Folder").build();
        when(folders.findById(folder.getId())).thenReturn(Optional.of(folder));
        return folder;
    }

    private Resource file() {
        Resource file = Resource.builder().id(UUID.randomUUID()).organization(org).createdBy(operator)
                .name("Map").type(ResourceType.file).s3Key("test-map").build();
        when(resources.findById(file.getId())).thenReturn(Optional.of(file));
        return file;
    }

    private void denyManagement(Organization owner) {
        doThrow(new ForbiddenException("Management permission required")).when(organizations)
                .ensureCurrentUserHasPermission(owner.getId(), OrgPermission.MANAGE_RESOURCES);
    }

    @Test
    void memberReadsAndDownloadsWithoutManagementPermission() {
        Resource file = file();
        when(storage.isEnabled()).thenReturn(true);
        when(storage.generatePresignedUrl(file.getS3Key())).thenReturn("signed");
        assertEquals("signed", resourceService.getResource(file.getId()).downloadUrl());
        assertEquals("signed", resourceService.getDownloadUrl(file.getId()));
        verify(organizations, times(2)).ensureCurrentUserIsMember(org.getId());
        verifyNoMoreInteractions(organizations);
    }

    @Test
    void memberCannotEditOrDeleteIncludingStoredFile() {
        Resource file = file();
        denyManagement(org);
        UpdateResourceRequest edit = new UpdateResourceRequest();
        edit.setName("Changed");
        assertThrows(ForbiddenException.class, () -> resourceService.updateResource(file.getId(), edit));
        assertThrows(ForbiddenException.class, () -> resourceService.deleteResource(file.getId()));
        assertEquals("Map", file.getName());
        verify(resources, never()).save(any());
        verify(resources, never()).delete(any());
        verifyNoInteractions(storage, broadcaster);
    }

    @Test
    void folderOwnerDeterminesPermissionForRenameMoveAndDelete() {
        ResourceFolder foreign = folder(otherOrg);
        denyManagement(otherOrg);
        UpdateFolderRequest edit = new UpdateFolderRequest();
        edit.setName("Changed");
        assertThrows(ForbiddenException.class, () -> folderService.updateFolder(foreign.getId(), edit));
        edit.setParentId(UUID.randomUUID());
        assertThrows(ForbiddenException.class, () -> folderService.updateFolder(foreign.getId(), edit));
        assertThrows(ForbiddenException.class, () -> folderService.deleteFolder(foreign.getId()));
        assertEquals("Folder", foreign.getName());
        verify(folders, never()).save(any());
        verify(folders, never()).delete(any());
        verifyNoInteractions(resources);
    }

    @Test
    void authorizedWritesCannotLinkDifferentWorkspaces() {
        ResourceFolder parent = folder(otherOrg);
        ResourceFolder own = folder(org);
        when(organizations.findOrgOrThrow(org.getId())).thenReturn(org);
        CreateFolderRequest create = new CreateFolderRequest();
        create.setParentId(parent.getId());
        assertThrows(ResourceNotFoundException.class, () -> folderService.createOrgFolder(org.getId(), create));
        UpdateFolderRequest move = new UpdateFolderRequest();
        move.setParentId(parent.getId());
        assertThrows(ResourceNotFoundException.class, () -> folderService.updateFolder(own.getId(), move));
        Resource file = file();
        UpdateResourceRequest fileMove = new UpdateResourceRequest();
        fileMove.setFolderId(parent.getId());
        assertThrows(ResourceNotFoundException.class, () -> resourceService.updateResource(file.getId(), fileMove));
        CreateResourceRequest doc = new CreateResourceRequest();
        doc.setType("document");
        doc.setFolderId(parent.getId());
        assertThrows(ResourceNotFoundException.class, () -> resourceService.createOrgResource(org.getId(), doc, null));
        verify(folders, never()).save(any());
        verify(resources, never()).save(any());
        verifyNoInteractions(storage);
    }

    @Test
    void cannotMoveIntoDescendant() {
        ResourceFolder root = folder(org);
        ResourceFolder middle = ResourceFolder.builder().id(UUID.randomUUID()).organization(org).parent(root).build();
        ResourceFolder leaf = folder(org);
        leaf.setParent(middle);
        UpdateFolderRequest move = new UpdateFolderRequest();
        move.setParentId(leaf.getId());
        assertThrows(BadRequestException.class, () -> folderService.updateFolder(root.getId(), move));
        assertNull(root.getParent());
        verify(folders, never()).save(any());
    }

    @Test
    void managerCanMoveFolderWithinWorkspaceAndRemoveFile() {
        ResourceFolder parent = folder(org);
        ResourceFolder child = folder(org);
        when(folders.save(child)).thenReturn(child);
        UpdateFolderRequest move = new UpdateFolderRequest();
        move.setParentId(parent.getId());
        assertEquals(parent.getId(), folderService.updateFolder(child.getId(), move).parentId());
        Resource file = file();
        when(storage.isEnabled()).thenReturn(true);
        resourceService.deleteResource(file.getId());
        verify(organizations, times(2)).ensureCurrentUserHasPermission(org.getId(), OrgPermission.MANAGE_RESOURCES);
        verify(storage).delete(file.getS3Key());
        verify(resources).delete(file);
    }
}
