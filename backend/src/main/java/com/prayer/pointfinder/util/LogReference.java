package com.prayer.pointfinder.util;

import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.HexFormat;
import java.util.Locale;

public final class LogReference {
    private static final String ALGORITHM = "HmacSHA256";
    private static final SecretKey PROCESS_KEY = generateKey();

    private LogReference() {}

    public static String device(String id) {
        return fingerprint("device", id);
    }

    public static String email(String address) {
        return fingerprint("email", address == null ? null : address.strip().toLowerCase(Locale.ROOT));
    }

    private static SecretKey generateKey() {
        try {
            KeyGenerator generator = KeyGenerator.getInstance(ALGORITHM);
            generator.init(256);
            return generator.generateKey();
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static String fingerprint(String namespace, String value) {
        if (value == null || value.isBlank()) return "none";
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(PROCESS_KEY);
            mac.update(namespace.getBytes(StandardCharsets.UTF_8));
            mac.update((byte) 0);
            return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)), 0, 12);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
