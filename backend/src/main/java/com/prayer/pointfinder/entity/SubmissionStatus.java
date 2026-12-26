package com.prayer.pointfinder.entity;

public enum SubmissionStatus {
    pending,
    approved,
    rejected,
    correct;

    /** Approved by a person or graded correct: the base counts as completed. */
    public boolean isCompletion() {
        return this == approved || this == correct;
    }
}
