package com.prayer.pointfinder.service;

import java.awt.geom.AffineTransform;
import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Phones store photos the way the sensor was held and record how to turn them in the EXIF
 * orientation tag. ImageIO ignores that tag, so whoever renders the pixels has to apply it.
 *
 * <p>The JPEG segments are read directly: ImageIO's own metadata reader rejects files whose EXIF
 * block comes before the JFIF one.
 */
final class ExifOrientation {

    static final int UPRIGHT = 1;

    private static final int START_OF_IMAGE = 0xFFD8;
    private static final int APP1 = 0xFFE1;
    private static final int START_OF_SCAN = 0xFFDA;
    private static final byte[] EXIF_HEADER = "Exif\0\0".getBytes(StandardCharsets.US_ASCII);
    private static final int ORIENTATION_TAG = 0x0112;
    private static final int ENTRY_SIZE = 12;

    private ExifOrientation() {
    }

    /** The orientation (1 to 8) of a JPEG file; upright for other files and when absent or unreadable. */
    static int of(Path file) {
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(Files.newInputStream(file)))) {
            if (in.readUnsignedShort() != START_OF_IMAGE) return UPRIGHT;
            // Every segment before the picture data is a marker followed by its own length.
            for (int marker = in.readUnsignedShort(); marker > 0xFF00 && marker != START_OF_SCAN; marker = in.readUnsignedShort()) {
                int length = in.readUnsignedShort() - 2;
                if (length < 0) return UPRIGHT;
                if (marker == APP1) {
                    byte[] segment = in.readNBytes(length);
                    if (startsWithExif(segment)) return parse(segment);
                } else {
                    in.skipNBytes(length);
                }
            }
        } catch (IOException e) {
            // Damaged metadata must not cost the photo its thumbnail.
            return UPRIGHT;
        }
        return UPRIGHT;
    }

    static boolean swapsSides(int orientation) {
        return orientation >= 5;
    }

    /** Maps the stored {@code width} by {@code height} pixels onto the upright picture. */
    static AffineTransform upright(int orientation, int width, int height) {
        return switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, width, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, width, height);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, height);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, height, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, height, width);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, width);
            default -> new AffineTransform();
        };
    }

    private static boolean startsWithExif(byte[] segment) {
        if (segment.length < EXIF_HEADER.length) return false;
        for (int i = 0; i < EXIF_HEADER.length; i++) {
            if (segment[i] != EXIF_HEADER[i]) return false;
        }
        return true;
    }

    /** Reads the tag from the first directory of the TIFF block that follows the EXIF header. */
    private static int parse(byte[] segment) {
        try {
            ByteBuffer tiff = ByteBuffer.wrap(segment, EXIF_HEADER.length, segment.length - EXIF_HEADER.length).slice();
            tiff.order(tiff.get(0) == 'I' ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
            int directory = tiff.getInt(4);
            int entries = Short.toUnsignedInt(tiff.getShort(directory));
            for (int i = 0; i < entries; i++) {
                int entry = directory + 2 + i * ENTRY_SIZE;
                if (Short.toUnsignedInt(tiff.getShort(entry)) == ORIENTATION_TAG) {
                    int value = Short.toUnsignedInt(tiff.getShort(entry + 8));
                    return value >= 1 && value <= 8 ? value : UPRIGHT;
                }
            }
            return UPRIGHT;
        } catch (IndexOutOfBoundsException e) {
            return UPRIGHT;
        }
    }
}
