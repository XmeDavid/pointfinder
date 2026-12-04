package com.prayer.pointfinder.service;

import com.prayer.pointfinder.util.LogReference;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

@Slf4j
@Service
@RequiredArgsConstructor
public class EmailService {
    private static final String BRAND_NAME = "PointFinder";
    private static final String CONFIRM_EMAIL = "/api/auth/confirm-email?token={token}";

    private final JavaMailSender mailSender;
    private final EmailLinks links;

    private volatile String emailTemplateCache;

    @Value("${app.mail.from}")
    private String fromAddress;

    @Value("${app.mail.enabled}")
    private boolean mailEnabled;

    @Async
    public void sendRegistrationInvite(String toEmail, String token, String inviterName, String requestHost) {
        String subject = "You've been invited to " + BRAND_NAME;
        String registrationLink = links.link(requestHost, "/register/{token}", token);
        String safeInviterName = escapeHtml(inviterName);
        String html = buildEmailTemplate(
                "Operator invitation",
                "You're invited to " + BRAND_NAME,
                """
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    <strong>%s</strong> invited you to join as a game operator on <strong>%s</strong>.
                </p>
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    Create your account to access the dashboard and start managing your games.
                </p>
                """.formatted(safeInviterName, BRAND_NAME),
                "Create Account",
                registrationLink
        );

        sendHtmlEmail(toEmail, subject, html);
    }

    @Async
    public void sendSelfRegistrationEmail(String toEmail, String token, String requestHost) {
        String subject = "Complete your " + BRAND_NAME + " registration";
        String registrationLink = links.link(requestHost, "/register/{token}", token);
        String html = buildEmailTemplate(
                "Registration",
                "Complete your registration",
                """
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    You requested to create an account on <strong>%s</strong>.
                </p>
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    Click the button below to continue your registration and set up your account.
                </p>
                """.formatted(BRAND_NAME),
                "Continue Registration",
                registrationLink
        );

        sendHtmlEmail(toEmail, subject, html);
    }

    @Async
    public void sendPasswordResetEmail(String toEmail, String token, String requestHost) {
        String subject = "Reset your " + BRAND_NAME + " password";
        String resetLink = links.link(requestHost, "/reset-password/{token}", token);
        String html = buildEmailTemplate(
                "Password reset",
                "Reset your password",
                """
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    We received a request to reset your password for your <strong>%s</strong> account.
                </p>
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    Click the button below to set a new password. This link will expire in <strong>1 hour</strong>.
                </p>
                """.formatted(BRAND_NAME),
                "Reset Password",
                resetLink
        );

        sendHtmlEmail(toEmail, subject, html);
    }

    @Async
    public void sendOrgInvite(String toEmail, String orgName, String inviterName, String requestHost) {
        String subject = "You've been invited to join " + escapeHtml(orgName) + " on " + BRAND_NAME;
        String link = links.link(requestHost, "/dashboard");
        String safeInviterName = escapeHtml(inviterName);
        String safeOrgName = escapeHtml(orgName);
        String html = buildEmailTemplate(
                "Organization invitation",
                "You're invited to join " + safeOrgName,
                """
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    <strong>%s</strong> has invited you to join <strong>%s</strong> on <strong>%s</strong>.
                </p>
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    Log in to accept the invitation from your dashboard.
                </p>
                """.formatted(safeInviterName, safeOrgName, BRAND_NAME),
                "View Invitation",
                link
        );

        sendHtmlEmail(toEmail, subject, html);
    }

    @Async
    public void sendOrgRegistrationInvite(String toEmail, String token, String orgName, String inviterName, String requestHost) {
        String subject = "You've been invited to join " + escapeHtml(orgName) + " on " + BRAND_NAME;
        String registrationLink = links.link(requestHost, "/register/{token}?org=true", token);
        String safeInviterName = escapeHtml(inviterName);
        String safeOrgName = escapeHtml(orgName);
        String html = buildEmailTemplate(
                "Organization invitation",
                "You're invited to join " + safeOrgName,
                """
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    <strong>%s</strong> has invited you to join <strong>%s</strong> on <strong>%s</strong>.
                </p>
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    Create your account to get started.
                </p>
                """.formatted(safeInviterName, safeOrgName, BRAND_NAME),
                "Create Account",
                registrationLink
        );

        sendHtmlEmail(toEmail, subject, html);
    }

    @Async
    public void sendEmailChangeConfirmation(String newEmail, String token, String requestHost) {
        String actionUrl = links.link(requestHost, CONFIRM_EMAIL, token);

        String contentHtml = "<p style=\"margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;\">"
                + "A request was made to change your email address on <strong>" + BRAND_NAME + "</strong>.</p>"
                + "<p style=\"margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;\">"
                + "Click the button below to confirm this change. This link will expire in <strong>24 hours</strong>.</p>"
                + "<p style=\"margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;\">"
                + "If you didn't request this change, you can safely ignore this email.</p>";

        String html = buildEmailTemplate("Email Change", "Confirm your new email", contentHtml,
                "Confirm Email Change", actionUrl);

        sendHtmlEmail(newEmail, BRAND_NAME + " \u2014 Confirm Email Change", html);
    }

    @Async
    public void sendParticipantVerification(String toEmail, String token, String requestHost) {
        String actionUrl = links.link(requestHost, CONFIRM_EMAIL, token);

        String contentHtml = "<p style=\"margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;\">"
                + "Your <strong>" + BRAND_NAME + "</strong> account is ready and your game progress is saved to it.</p>"
                + "<p style=\"margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;\">"
                + "Confirm this address so you can recover your games from any device. The link expires in <strong>24 hours</strong>.</p>"
                + "<p style=\"margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;\">"
                + "If you didn't create this account, you can safely ignore this email.</p>";

        String html = buildEmailTemplate("Welcome", "Confirm your email", contentHtml,
                "Confirm Email", actionUrl);

        sendHtmlEmail(toEmail, BRAND_NAME + " \u2014 Confirm your email", html);
    }

    @Async
    public void sendGameInvite(String toEmail, String gameName, String inviterName, String requestHost) {
        String subject = "You've been invited to operate a game on " + BRAND_NAME;
        String link = links.link(requestHost, "/dashboard");
        String safeInviterName = escapeHtml(inviterName);
        String safeGameName = escapeHtml(gameName);
        String html = buildEmailTemplate(
                "Game invitation",
                "You're invited to operate a game",
                """
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    <strong>%s</strong> invited you to operate <strong>%s</strong> on <strong>%s</strong>.
                </p>
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    Sign in to your account to review and accept the invitation.
                </p>
                """.formatted(safeInviterName, safeGameName, BRAND_NAME),
                "Open " + BRAND_NAME,
                link
        );

        sendHtmlEmail(toEmail, subject, html);
    }

    /**
     * OW-06: tells the moderation recipients that a listing received its first
     * open report. Everything organizer- or reporter-written is escaped.
     */
    @Async
    public void sendModerationAlert(java.util.List<String> recipients, String gameName, String reason, String details, String reporterName) {
        String subject = "Explore listing reported: " + gameName.replaceAll("[\\r\\n]+", " ");
        String link = links.link(null, "/admin");
        String detailsHtml = details == null || details.isBlank() ? "" : """
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6; white-space: pre-line;">%s</p>
                """.formatted(escapeHtml(details));
        String html = buildEmailTemplate(
                "Moderation",
                "A listing was reported",
                """
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    <strong>%s</strong> reported <strong>%s</strong> in Explore as <strong>%s</strong>.
                </p>
                %s
                <p style="margin: 0 0 14px; color: #404040; font-size: 16px; line-height: 1.6;">
                    Review it in the admin panel's Reports tab: dismiss the report or remove the listing.
                </p>
                """.formatted(escapeHtml(reporterName), escapeHtml(gameName), escapeHtml(reason), detailsHtml),
                "Open reports",
                link
        );
        for (String recipient : recipients) {
            sendHtmlEmail(recipient, subject, html);
        }
    }

    private String loadEmailTemplate() {
        if (emailTemplateCache != null) {
            return emailTemplateCache;
        }
        try (InputStream is = getClass().getResourceAsStream("/templates/email-template.html")) {
            if (is == null) {
                throw new IllegalStateException("Email template not found: /templates/email-template.html");
            }
            emailTemplateCache = new String(is.readAllBytes(), StandardCharsets.UTF_8);
            return emailTemplateCache;
        } catch (IOException e) {
            throw new IllegalStateException("Failed to load email template", e);
        }
    }

    private String buildEmailTemplate(String label, String title, String contentHtml, String ctaLabel, String actionUrl) {
        return loadEmailTemplate()
                .replace("{{LABEL}}", escapeHtml(label))
                .replace("{{TITLE}}", escapeHtml(title))
                .replace("{{CONTENT_HTML}}", contentHtml)
                .replace("{{ACTION_URL}}", escapeHtml(actionUrl))
                .replace("{{CTA_LABEL}}", escapeHtml(ctaLabel));
    }

    private String escapeHtml(String value) {
        if (value == null) {
            return "";
        }
        return value
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }

    private void sendHtmlEmail(String to, String subject, String htmlBody) {
        String recipientRef = LogReference.email(to);
        if (!mailEnabled) {
            log.info("Mail disabled recipientRef={}", recipientRef);
            return;
        }

        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
            helper.setFrom(fromAddress);
            helper.setTo(to);
            helper.setSubject(subject);
            helper.setText(htmlBody, true);
            mailSender.send(message);
            log.info("Email sent recipientRef={}", recipientRef);
        } catch (MessagingException e) {
            log.error("Failed to send email recipientRef={} category={}", recipientRef, e.getClass().getSimpleName());
        } catch (MailException e) {
            throw new MailSendException("Failed to send email recipientRef=" + recipientRef + " category=" + e.getClass().getSimpleName());
        }
    }
}
