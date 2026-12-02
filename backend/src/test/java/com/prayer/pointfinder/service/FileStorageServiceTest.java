package com.prayer.pointfinder.service;

import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.FileStorageException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FileStorageServiceTest {

    @TempDir
    Path tempDir;

    private FileStorageService fileStorageService;

    @BeforeEach
    void setUp() {
        ObjectStorageService objectStorageService = mock(ObjectStorageService.class);
        when(objectStorageService.isEnabled()).thenReturn(false);
        fileStorageService = new FileStorageService(objectStorageService);
        ReflectionTestUtils.setField(fileStorageService, "uploadsPath", tempDir.toString());
        ReflectionTestUtils.setField(fileStorageService, "maxFileSizeBytes", 1024L * 1024L * 1024L);
        fileStorageService.init();
    }

    @Test
    void rolledBackDirectUploadRemovesEvenAPartiallyWrittenFile() throws IOException {
        UUID gameId = UUID.randomUUID();
        byte[] jpeg = {(byte) 0xff, (byte) 0xd8, (byte) 0xff, 0};
        var upload = new MockMultipartFile("file", "photo.jpg", "image/jpeg", jpeg) {
            @Override public void transferTo(Path target) throws IOException {
                Files.write(target, new byte[]{1});
                throw new IOException("Interrupted write");
            }
        };
        TransactionSynchronizationManager.initSynchronization();
        try {
            assertThrows(FileStorageException.class, () -> fileStorageService.store(upload, gameId));
            TransactionSynchronizationManager.getSynchronizations().forEach(
                    sync -> sync.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
            try (var files = Files.list(tempDir.resolve(gameId.toString()))) {
                assertEquals(0, files.count());
            }
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void storeAcceptsValidPngAndValidatesStoredUrl() {
        UUID gameId = UUID.randomUUID();
        byte[] pngHeader = new byte[]{
                (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A
        };
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "photo.png",
                "image/png",
                pngHeader
        );

        String fileUrl = fileStorageService.store(file, gameId);
        assertNotNull(fileUrl);
        assertTrue(fileUrl.startsWith("/api/games/" + gameId + "/files/"));
        assertTrue(fileUrl.endsWith(".png"));

        String validated = fileStorageService.validateStoredFileUrl(fileUrl, gameId);
        assertEquals(fileUrl, validated);
    }

    @Test
    void validateStoredFileUrlAcceptsPlayerApiPathAndNormalizes() {
        UUID gameId = UUID.randomUUID();
        byte[] jpegHeader = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x00};
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "photo.jpg",
                "image/jpeg",
                jpegHeader
        );

        String canonicalUrl = fileStorageService.store(file, gameId);
        String filename = canonicalUrl.substring(canonicalUrl.lastIndexOf('/') + 1);
        String playerUrl = "/api/player/files/" + gameId + "/" + filename;

        String validated = fileStorageService.validateStoredFileUrl(playerUrl, gameId);
        assertEquals(canonicalUrl, validated);
    }

    @Test
    void storeRejectsSpoofedMimeTypeWhenPayloadIsNotImage() {
        UUID gameId = UUID.randomUUID();
        MockMultipartFile spoofedFile = new MockMultipartFile(
                "file",
                "photo.jpg",
                "image/jpeg",
                "this-is-not-an-image".getBytes()
        );

        assertThrows(BadRequestException.class, () -> fileStorageService.store(spoofedFile, gameId));
    }

    @Test
    void storeAcceptsMp4WhenHeaderMatches() {
        UUID gameId = UUID.randomUUID();
        byte[] mp4Header = new byte[]{
                0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'
        };
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "clip.mp4",
                "video/mp4",
                mp4Header
        );

        String fileUrl = fileStorageService.store(file, gameId);
        assertTrue(fileUrl.endsWith(".mp4"));
    }

    @Test
    void validateStoredFileUrlRejectsWrongGameReference() {
        UUID ownerGameId = UUID.randomUUID();
        UUID otherGameId = UUID.randomUUID();
        byte[] jpegHeader = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x00};
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "photo.jpg",
                "image/jpeg",
                jpegHeader
        );

        String fileUrl = fileStorageService.store(file, ownerGameId);
        assertThrows(BadRequestException.class, () -> fileStorageService.validateStoredFileUrl(fileUrl, otherGameId));
    }

    @Test
    void validateStoredFileUrlRejectsExternalUrls() {
        UUID gameId = UUID.randomUUID();
        assertThrows(
                BadRequestException.class,
                () -> fileStorageService.validateStoredFileUrl("https://evil.example/payload.jpg", gameId)
        );
    }

    @Test
    void loadFileRejectsPathTraversal() {
        UUID gameId = UUID.randomUUID();
        assertThrows(BadRequestException.class, () -> fileStorageService.loadFile(gameId, "../../../etc/passwd"));
    }

    @Test
    void loadFileRejectsSlashInFilename() {
        UUID gameId = UUID.randomUUID();
        assertThrows(BadRequestException.class, () -> fileStorageService.loadFile(gameId, "sub/file.jpg"));
    }
}
