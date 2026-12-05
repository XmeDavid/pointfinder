package com.prayer.pointfinder.repository;

final class IncomingStructureReferences {
    private IncomingStructureReferences() {}

    static final String EXISTS = "select exists(select 1 from (";
    static final String IN_GAME = ") as edges(owner_game, target_game, target_id) where target_game = :gameId and owner_game <> target_game";
    static final String BASE = """
            select s.game_id, b.game_id, b.id from stages s join bases b on b.id = s.trigger_base_id
            union all select a.game_id, b.game_id, b.id from assignments a join bases b on b.id = a.base_id
            union all select c.game_id, b.game_id, b.id from challenge_unlocks_bases u
                join challenges c on c.id = u.challenge_id join bases b on b.id = u.base_id
            """;
    static final String CHALLENGE = """
            select b.game_id, c.game_id, c.id from bases b join challenges c on c.id = b.fixed_challenge_id
            union all select a.game_id, c.game_id, c.id from assignments a join challenges c on c.id = a.challenge_id
            """;
    static final String TEAM = "select a.game_id, t.game_id, t.id from assignments a join teams t on t.id = a.team_id";
    static final String GAME = BASE + " union all " + CHALLENGE + " union all " + TEAM + """

            union all select b.game_id, s.game_id, s.id from bases b join stages s on s.id = b.stage_id
            union all select b.game_id, t.game_id, t.id from base_tags bt
                join bases b on b.id = bt.base_id join game_tags t on t.id = bt.tag_id
            union all select c.game_id, t.game_id, t.id from challenge_tags ct
                join challenges c on c.id = ct.challenge_id join game_tags t on t.id = ct.tag_id
            union all select b.game_id, r.game_id, r.id from resource_embeds e
                join bases b on b.id = e.base_id join resources r on r.id = e.resource_id
            union all select c.game_id, r.game_id, r.id from resource_embeds e
                join challenges c on c.id = e.challenge_id join resources r on r.id = e.resource_id
            """;
    static final String TARGET = IN_GAME + " and target_id = :targetId)";
}
