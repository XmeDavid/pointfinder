package com.prayer.pointfinder.dto.response;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ErrorCode;

import java.util.List;
import java.util.Map;
import java.util.UUID;

public record GameReadinessResponse(List<Issue> issues, int totalRules, boolean legacyNote, boolean legacyChoiceNote) {
    public enum Code {
        alreadyLive, activeGameLimit, orgLiveLimit, scheduledStart, noBases, nfcUnlinked,
        locationPlan, coordinates, radius, overlap, noTeams, challengeCount, invalidAssignment, invalidLink,
        routeDependency, gameVariable, challengeVariable, variableReference, locationUnassigned, assignmentPool, invalidPin
    }

    public record Issue(Code code, UUID entityId, Map<String, String> params, @JsonIgnore String message,
                        @JsonIgnore boolean additional) {
        public Issue(Code code, UUID entityId, Map<String, String> params, String message) {
            this(code, entityId, params, message, false);
        }
        public BadRequestException rejection() {
            ErrorCode errorCode = switch (code) {
                case activeGameLimit -> ErrorCode.QUOTA_ACTIVE_GAMES_EXCEEDED;
                case orgLiveLimit -> ErrorCode.QUOTA_LIVE_GAMES_EXCEEDED;
                case locationPlan -> ErrorCode.QUOTA_LOCATION_CHECK_IN_NOT_ALLOWED;
                case routeDependency -> ErrorCode.BASE_ORDER_DEPENDENCY_CONFLICT;
                case gameVariable, challengeVariable, variableReference -> ErrorCode.VARIABLE_REFERENCE_UNDEFINED;
                default -> null;
            };
            var details = new java.util.HashMap<String, String>();
            details.put("readinessCode", code.name());
            if (code == Code.routeDependency) details.put("sequenceNumber", params.get("sequenceNumber"));
            return new BadRequestException(errorCode == ErrorCode.VARIABLE_REFERENCE_UNDEFINED
                    ? "Team variables incomplete: " + message : message, errorCode, details);
        }
    }
}
