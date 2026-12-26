package com.prayer.pointfinder.dto.response;

import java.util.UUID;

/**
 * What the registration page learns from a raw invite token.
 *
 * <p>One token endpoint serves two kinds of invite. An operator invite carries
 * only the address it was sent to. An org invite — the link behind
 * {@code /register/{token}?org=true} — also names the organization, so the
 * page can say which club the visitor is joining before they type anything.
 * {@code orgId} and {@code orgName} are null for an operator invite.
 * {@code inviterName} and {@code gameName} are null when nobody in particular
 * invited, or when the invitation is not for one game.
 */
public record InviteTokenResponse(String email, UUID orgId, String orgName, String inviterName, String gameName) {

    public static InviteTokenResponse forOperator(String email, String inviterName, String gameName) {
        return new InviteTokenResponse(email, null, null, inviterName, gameName);
    }

    public static InviteTokenResponse forOrg(String email, UUID orgId, String orgName, String inviterName) {
        return new InviteTokenResponse(email, orgId, orgName, inviterName, null);
    }
}
