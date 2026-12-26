package com.prayer.pointfinder.exception;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.User;
import io.jsonwebtoken.JwtException;
import lombok.extern.slf4j.Slf4j;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.TypeMismatchException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.HandlerMapping;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Pattern AUTH_MESSAGE_PATTERN = Pattern.compile(
            "No authenticated (user|player|operator) found", Pattern.CASE_INSENSITIVE);

    public record ErrorResponse(
            int status,
            String message,
            Map<String, String> errors,
            Instant timestamp,
            String traceId,
            @JsonInclude(JsonInclude.Include.NON_NULL) String code,
            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean retryable
    ) {}

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorResponse> handleAccessDenied(AccessDeniedException ex, HttpServletRequest request) {
        // Thrown by WebSocketAuthChannelInterceptor and Spring Security.
        // Return 403 with a clean message; do not leak internal auth state.
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        UUID actorId = switch (auth == null ? null : auth.getPrincipal()) {
            case User user -> user.getId();
            case Player player -> player.getId();
            case null, default -> null;
        };
        log.warn("[AUTH] operation=accessDenied method={} route={} actorId={}",
                request.getMethod(), request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE), actorId);
        return jsonError(HttpStatus.FORBIDDEN, "You are not authorized to perform this action");
    }

    @ExceptionHandler(JwtException.class)
    public ResponseEntity<ErrorResponse> handleJwtException(JwtException ex) {
        // Thrown when a JWT is malformed, expired, or missing a required claim.
        return jsonError(HttpStatus.UNAUTHORIZED, "Session expired. Please log in again.");
    }

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ErrorResponse> handleNotFound(ResourceNotFoundException ex) {
        return jsonError(HttpStatus.NOT_FOUND, ex.getMessage());
    }

    @ExceptionHandler(BadRequestException.class)
    public ResponseEntity<ErrorResponse> handleBadRequest(BadRequestException ex) {
        return jsonError(HttpStatus.BAD_REQUEST, ex.getMessage(), ex.getErrors(), null,
                ex.getErrorCode() != null ? ex.getErrorCode().name() : null, null);
    }

    @ExceptionHandler(ConflictException.class)
    public ResponseEntity<ErrorResponse> handleConflict(ConflictException ex) {
        return jsonError(HttpStatus.CONFLICT, ex.getMessage(), ex.getErrors(), null,
                ex.getErrorCode() != null ? ex.getErrorCode().name() : null, null);
    }

    @ExceptionHandler(com.prayer.pointfinder.service.ratelimit.RateLimitStoreUnavailableException.class)
    public ResponseEntity<ErrorResponse> handleRateLimitStoreUnavailable(
            com.prayer.pointfinder.service.ratelimit.RateLimitStoreUnavailableException ex) {
        // Fail closed: the shared limiter could not decide, so the request is
        // refused rather than allowed through unprotected.
        log.error("Rate-limit store unavailable: {} category={}", ex.getMessage(),
                ex.getCause() == null ? "unknown" : ex.getCause().getClass().getSimpleName());
        return jsonError(HttpStatus.SERVICE_UNAVAILABLE, "Service temporarily unavailable. Please try again shortly.");
    }

    @ExceptionHandler(com.prayer.pointfinder.oidc.OidcSessions.SessionEndedException.class)
    public ResponseEntity<ErrorResponse> handleSessionEnded(com.prayer.pointfinder.oidc.OidcSessions.SessionEndedException ex) {
        return jsonError(HttpStatus.UNAUTHORIZED, ex.getMessage());
    }

    @ExceptionHandler(com.prayer.pointfinder.oidc.OidcSessions.UnconfirmedException.class)
    public ResponseEntity<ErrorResponse> handleUnconfirmedSession(com.prayer.pointfinder.oidc.OidcSessions.UnconfirmedException ex) {
        return jsonError(HttpStatus.SERVICE_UNAVAILABLE, ex.getMessage(), null, null, ex.code().name(), Boolean.TRUE);
    }

    @ExceptionHandler(RateLimitExceededException.class)
    public ResponseEntity<ErrorResponse> handleRateLimit(RateLimitExceededException ex, HttpServletResponse response) {
        if (ex.getRetryAfterSeconds() != null) {
            response.setHeader(HttpHeaders.RETRY_AFTER, ex.getRetryAfterSeconds().toString());
        }
        return jsonError(HttpStatus.TOO_MANY_REQUESTS, ex.getMessage(), null, null,
                ex.getErrorCode() != null ? ex.getErrorCode().name() : null, Boolean.TRUE);
    }

    @ExceptionHandler(UploadSessionException.class)
    public ResponseEntity<ErrorResponse> handleUploadSession(UploadSessionException ex) {
        return jsonError(ex.getStatus(), ex.getMessage(), null, null, ex.getCode(), ex.isRetryable());
    }

    /**
     * Hibernate optimistic-locking conflict: two operators modified the same
     * entity concurrently. The second writer loses and gets a 409 with code
     * {@code TAG_MODIFIED_CONCURRENTLY} so the client knows to reload and retry.
     */
    @ExceptionHandler(ObjectOptimisticLockingFailureException.class)
    public ResponseEntity<ErrorResponse> handleOptimisticLocking(ObjectOptimisticLockingFailureException ex) {
        log.warn("Optimistic lock conflict on entity={} id={}", ex.getPersistentClassName(), ex.getIdentifier());
        return jsonError(HttpStatus.CONFLICT,
                "This resource was modified concurrently. Please reload and try again.",
                null, null, ErrorCode.TAG_MODIFIED_CONCURRENTLY.name(), null);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> handleDataIntegrityViolation(DataIntegrityViolationException ex) {
        if (containsConstraint(ex, "uq_upload_sessions_game_player_media_item_recoverable")) {
            return jsonError(
                    HttpStatus.CONFLICT,
                    "Upload session already exists for this media item; retry create to resume it",
                    null,
                    null,
                    "UPLOAD_MEDIA_ITEM_RACE",
                    true
            );
        }
        String message = mapDataIntegrityMessage(ex);
        if ("Data integrity violation".equals(message)) {
            log.warn("Unmapped data integrity violation", ex);
        }
        return jsonError(HttpStatus.CONFLICT, message);
    }

    @ExceptionHandler(ForbiddenException.class)
    public ResponseEntity<ErrorResponse> handleForbidden(ForbiddenException ex) {
        return jsonError(HttpStatus.FORBIDDEN, ex.getMessage(), null, null,
                ex.getErrorCode() != null ? ex.getErrorCode().name() : null, null);
    }

    @ExceptionHandler(FileStorageException.class)
    public ResponseEntity<ErrorResponse> handleFileStorage(FileStorageException ex) {
        log.error("File storage error", ex);
        return jsonError(HttpStatus.INTERNAL_SERVER_ERROR, "File storage error");
    }

    @ExceptionHandler(BadCredentialsException.class)
    public ResponseEntity<ErrorResponse> handleBadCredentials(BadCredentialsException ex) {
        return jsonError(HttpStatus.UNAUTHORIZED, "Invalid email or password");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorResponse> handleUnreadableBody(HttpMessageNotReadableException ex) {
        return jsonError(HttpStatus.BAD_REQUEST, "Invalid request body. Check field types and numeric values.");
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException ex) {
        Map<String, String> errors = new HashMap<>();
        ex.getBindingResult().getAllErrors().forEach(error -> {
            if (error instanceof FieldError fieldError) {
                errors.put(fieldError.getField(), fieldError.getDefaultMessage());
            } else {
                errors.put(error.getObjectName(), error.getDefaultMessage());
            }
        });
        return jsonError(HttpStatus.BAD_REQUEST, "Validation failed", errors);
    }

    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<ErrorResponse> handleIllegalState(IllegalStateException ex) {
        String msg = ex.getMessage();
        if (msg != null && AUTH_MESSAGE_PATTERN.matcher(msg).find()) {
            return jsonError(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        return jsonError(HttpStatus.BAD_REQUEST, ex.getMessage());
    }

    /** A path or query value of the wrong type, such as an id that is not a UUID. */
    @ExceptionHandler(TypeMismatchException.class)
    public ResponseEntity<ErrorResponse> handleTypeMismatch(TypeMismatchException ex) {
        return jsonError(HttpStatus.BAD_REQUEST, "Invalid value in the request address");
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleGeneral(Exception ex) {
        // Spring's own refusals (unknown address, wrong method, missing parameter, body too
        // large) carry their status. They are the caller's mistake, not a server fault.
        if (ex instanceof org.springframework.web.ErrorResponse refusal && refusal.getStatusCode().is4xxClientError()) {
            HttpStatus status = HttpStatus.valueOf(refusal.getStatusCode().value());
            return jsonError(status, status.getReasonPhrase());
        }
        String traceId = UUID.randomUUID().toString();
        log.error("Unhandled exception [traceId={}]", traceId, ex);
        return jsonError(HttpStatus.INTERNAL_SERVER_ERROR, "Internal server error", null, traceId);
    }

    /** Build a JSON error response that always sets Content-Type: application/json,
     *  preventing Spring from trying to serialize ErrorResponse as video/mp4 etc.
     *  when the original request targeted a file endpoint. */
    private ResponseEntity<ErrorResponse> jsonError(HttpStatus status, String message) {
        return jsonError(status, message, null, null);
    }

    private ResponseEntity<ErrorResponse> jsonError(HttpStatus status, String message, Map<String, String> errors) {
        return jsonError(status, message, errors, null);
    }

    private ResponseEntity<ErrorResponse> jsonError(HttpStatus status, String message, Map<String, String> errors, String traceId) {
        return jsonError(status, message, errors, traceId, null, null);
    }

    private ResponseEntity<ErrorResponse> jsonError(
            HttpStatus status,
            String message,
            Map<String, String> errors,
            String traceId,
            String code,
            Boolean retryable
    ) {
        return ResponseEntity.status(status)
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ErrorResponse(status.value(), message, errors, Instant.now(), traceId, code, retryable));
    }

    private String mapDataIntegrityMessage(DataIntegrityViolationException ex) {
        String source = dataIntegritySource(ex);
        if (source == null) {
            return "Data integrity violation";
        }

        String normalized = source.toLowerCase();
        if (normalized.contains("uq_assignments_game_base_team")
                || normalized.contains("uq_assignments_game_base_allteams")) {
            return "Assignment conflicts with an existing assignment for this base/team scope";
        }
        if (normalized.contains("submissions_idempotency_key_key")) {
            return "A submission with this idempotency key already exists";
        }
        if (normalized.contains("idx_check_ins_team_base")) {
            return "Team has already checked in at this base";
        }
        if (normalized.contains("users_email_key")) {
            return "A user with this email already exists";
        }
        if (normalized.contains("teams_join_code_key")) {
            return "Generated team join code already exists. Please retry";
        }
        if (normalized.contains("operator_invites_token_key")) {
            return "Generated invite token already exists. Please retry";
        }

        return "Data integrity violation";
    }

    private boolean containsConstraint(DataIntegrityViolationException ex, String constraintName) {
        String source = dataIntegritySource(ex);
        return source != null && source.toLowerCase().contains(constraintName);
    }

    private String dataIntegritySource(DataIntegrityViolationException ex) {
        String source = ex.getMostSpecificCause() != null
                ? ex.getMostSpecificCause().getMessage()
                : ex.getMessage();
        return source;
    }
}
