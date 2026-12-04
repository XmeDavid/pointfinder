package com.prayer.pointfinder.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Locale;

final class GuestProof {
    private static final SecureRandom RANDOM = new SecureRandom();

    static String secret() { return randomHex(32); }

    static String code() { return "RJ" + randomHex(8).toUpperCase(Locale.ROOT); }

    static boolean isCode(String value) { return value.matches("RJ[A-F0-9]{16}"); }

    private static String randomHex(int bytes) {
        byte[] value = new byte[bytes];
        RANDOM.nextBytes(value);
        return HexFormat.of().formatHex(value);
    }

    static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    static boolean equalDigests(String expected, String stored) {
        return MessageDigest.isEqual(HexFormat.of().parseHex(expected), HexFormat.of().parseHex(stored));
    }

    private GuestProof() {}
}
