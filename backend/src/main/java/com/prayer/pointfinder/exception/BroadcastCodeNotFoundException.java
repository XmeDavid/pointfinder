package com.prayer.pointfinder.exception;

public class BroadcastCodeNotFoundException extends ResourceNotFoundException {
    public BroadcastCodeNotFoundException(String code) {
        super("Broadcast not found for code: " + code);
    }
}
