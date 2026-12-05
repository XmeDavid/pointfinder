package com.prayer.pointfinder.repository;

final class GameOperatorEligibility {
    private GameOperatorEligibility() {}

    static final String ROSTERED = "EXISTS (SELECT 1 FROM game_operators slot WHERE slot.game_id = g.id AND slot.user_id = u.id)";
    static final String PREDICATE = """
            u.blocked_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM user_subscriptions sub WHERE sub.user_id = u.id AND sub.status = 'frozen')
            AND NOT EXISTS (SELECT 1 FROM organizations org WHERE org.id = g.org_id AND org.subscription_status = 'frozen')
            AND (u.role = 'admin' OR (u.role = 'operator' AND (
                (g.created_by = u.id AND g.org_id IS NULL)
                OR EXISTS (SELECT 1 FROM org_memberships member WHERE member.org_id = g.org_id AND member.user_id = u.id
                           AND (g.created_by = u.id OR (member.permissions & 1) <> 0))
                OR ((g.created_by IS DISTINCT FROM u.id OR g.creator_explicitly_invited) AND
            """ + ROSTERED + "))))";
    static final String ACCOUNT = "FROM users u JOIN games g ON g.id = :game WHERE u.id = :account AND " + PREDICATE;
}
