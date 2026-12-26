package com.prayer.pointfinder.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.zip.CRC32;

import static org.junit.jupiter.api.Assertions.*;

class ThumbnailServiceTest {

    @TempDir
    Path tempDir;

    private ThumbnailService thumbnailService;

    @BeforeEach
    void setUp() {
        thumbnailService = new ThumbnailService();
    }

    @Test
    void generatesThumbnailWithCorrectWidth() throws IOException {
        Path source = createTestImage(1200, 800, "jpg");
        Path thumbnail = thumbnailService.generateThumbnail(source);

        assertNotNull(thumbnail);
        assertTrue(Files.exists(thumbnail));
        BufferedImage img = ImageIO.read(thumbnail.toFile());
        assertEquals(400, img.getWidth());
        assertEquals(267, img.getHeight());
    }

    @Test
    void thumbnailNamedWithThumbSuffix() throws IOException {
        Path source = createTestImage(800, 600, "jpg");
        Path thumbnail = thumbnailService.generateThumbnail(source);

        String name = thumbnail.getFileName().toString();
        assertTrue(name.endsWith("_thumb.jpg"), "Expected _thumb.jpg suffix, got: " + name);
        String originalName = source.getFileName().toString();
        String expectedPrefix = originalName.substring(0, originalName.lastIndexOf('.'));
        assertTrue(name.startsWith(expectedPrefix));
    }

    @Test
    void thumbnailOutputIsJpeg() throws IOException {
        Path source = createTestPng(600, 400);
        Path thumbnail = thumbnailService.generateThumbnail(source);

        assertTrue(thumbnail.getFileName().toString().endsWith("_thumb.jpg"));
        byte[] header = Files.newInputStream(thumbnail).readNBytes(3);
        assertEquals((byte) 0xFF, header[0]);
        assertEquals((byte) 0xD8, header[1]);
    }

    @Test
    void smallImageNotUpscaled() throws IOException {
        Path source = createTestImage(200, 150, "jpg");
        Path thumbnail = thumbnailService.generateThumbnail(source);

        BufferedImage img = ImageIO.read(thumbnail.toFile());
        assertEquals(200, img.getWidth());
        assertEquals(150, img.getHeight());
    }

    @Test
    void corruptFileReturnsNull() throws IOException {
        Path corrupt = tempDir.resolve("corrupt.jpg");
        Files.write(corrupt, new byte[]{0x00, 0x01, 0x02});

        Path result = thumbnailService.generateThumbnail(corrupt);
        assertNull(result);
    }

    @Test
    void videoFileSkipped() throws IOException {
        Path video = tempDir.resolve("clip.mp4");
        Files.write(video, new byte[]{0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm'});

        Path result = thumbnailService.generateThumbnail(video);
        assertNull(result);
    }

    /**
     * The EXIF standard says which visible edges the first stored row and column belong to. Each row
     * lists the visible corner found at the stored top-left, top-right, bottom-left and bottom-right.
     */
    @ParameterizedTest(name = "orientation {0}")
    @CsvSource({
            "1, TL, TR, BL, BR", "2, TR, TL, BR, BL", "3, BR, BL, TR, TL", "4, BL, BR, TL, TR",
            "5, TL, BL, TR, BR", "6, TR, BR, TL, BL", "7, BR, TR, BL, TL", "8, BL, TL, BR, TR"
    })
    void phonePhotosAreTurnedUpright(int orientation, Corner topLeft, Corner topRight, Corner bottomLeft, Corner bottomRight)
            throws IOException {
        boolean sideways = orientation >= 5;
        int width = sideways ? 800 : 1200;
        int height = sideways ? 1200 : 800;
        BufferedImage stored = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = stored.createGraphics();
        Corner[] corners = {topLeft, topRight, bottomLeft, bottomRight};
        for (int i = 0; i < corners.length; i++) {
            g.setColor(corners[i].color);
            g.fillRect(i % 2 * width / 2, i / 2 * height / 2, width / 2, height / 2);
        }
        g.dispose();
        for (ByteOrder order : List.of(ByteOrder.BIG_ENDIAN, ByteOrder.LITTLE_ENDIAN)) {
            Path source = tempDir.resolve("phone-" + orientation + order + ".jpg");
            Files.write(source, withOrientation(stored, orientation, order));

            BufferedImage thumbnail = ImageIO.read(thumbnailService.generateThumbnail(source).toFile());

            assertEquals(400, thumbnail.getWidth());
            assertEquals(267, thumbnail.getHeight());
            assertClose(Corner.TL, thumbnail.getRGB(100, 66));
            assertClose(Corner.TR, thumbnail.getRGB(300, 66));
            assertClose(Corner.BL, thumbnail.getRGB(100, 200));
            assertClose(Corner.BR, thumbnail.getRGB(300, 200));
        }
    }

    @Test
    void largePhotoIsScaledDown() throws IOException {
        Path source = createTestPng(6000, 4000);
        BufferedImage thumbnail = ImageIO.read(thumbnailService.generateThumbnail(source).toFile());

        assertEquals(400, thumbnail.getWidth());
        assertEquals(267, thumbnail.getHeight());
    }

    @Test
    void imageDeclaringEnormousSizeIsSkippedBeforeDecoding() throws IOException {
        Path source = createTestPng(10, 10);
        byte[] png = Files.readAllBytes(source);
        ByteBuffer header = ByteBuffer.wrap(png);
        // Width and height live in the IHDR chunk, followed by a checksum over type and data.
        header.putInt(16, 40_000).putInt(20, 40_000);
        CRC32 crc = new CRC32();
        crc.update(png, 12, 17);
        header.putInt(29, (int) crc.getValue());
        Files.write(source, png);

        assertNull(thumbnailService.generateThumbnail(source));
    }

    private enum Corner {
        TL(Color.RED), TR(Color.GREEN), BL(Color.BLUE), BR(Color.WHITE);

        private final Color color;

        Corner(Color color) {
            this.color = color;
        }
    }

    private static void assertClose(Corner expected, int rgb) {
        Color actual = new Color(rgb);
        int distance = Math.abs(expected.color.getRed() - actual.getRed())
                + Math.abs(expected.color.getGreen() - actual.getGreen())
                + Math.abs(expected.color.getBlue() - actual.getBlue());
        assertTrue(distance < 60, "Expected " + expected + " but found " + actual);
    }

    /** Writes a JPEG and inserts the EXIF block a phone would add right after the start marker. */
    private static byte[] withOrientation(BufferedImage image, int orientation, ByteOrder order) throws IOException {
        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        ImageIO.write(image, "jpg", jpeg);
        ByteBuffer tiff = ByteBuffer.allocate(26).order(order);
        tiff.put((order == ByteOrder.LITTLE_ENDIAN ? "II" : "MM").getBytes(StandardCharsets.US_ASCII))
                .putShort((short) 42).putInt(8).putShort((short) 1)
                .putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) orientation).putShort((short) 0)
                .putInt(0);
        ByteBuffer out = ByteBuffer.allocate(jpeg.size() + 36);
        out.put(jpeg.toByteArray(), 0, 2)
                .putShort((short) 0xFFE1).putShort((short) 34).put("Exif\0\0".getBytes(StandardCharsets.US_ASCII)).put(tiff.array())
                .put(jpeg.toByteArray(), 2, jpeg.size() - 2);
        return out.array();
    }

    private Path createTestImage(int width, int height, String format) throws IOException {
        BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < width; x++) {
            for (int y = 0; y < height; y++) {
                img.setRGB(x, y, 0x336699);
            }
        }
        Path file = tempDir.resolve("test-" + width + "x" + height + "." + format);
        ImageIO.write(img, format, file.toFile());
        return file;
    }

    private Path createTestPng(int width, int height) throws IOException {
        BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        Path file = tempDir.resolve("test-" + width + "x" + height + ".png");
        ImageIO.write(img, "png", file.toFile());
        return file;
    }
}
