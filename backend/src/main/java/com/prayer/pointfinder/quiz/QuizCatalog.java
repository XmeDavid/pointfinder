package com.prayer.pointfinder.quiz;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.*;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.security.SecurityUtils;
import com.prayer.pointfinder.service.GameAccessService;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import static com.prayer.pointfinder.quiz.QuizTypes.*;
import static com.prayer.pointfinder.quiz.QuizGrading.require;

@Service @RequiredArgsConstructor
public class QuizCatalog {
    private final GameRepository games;
    private final GameAccessService access;
    private final ResourceRepository resources;
    private final EntityManager entities;
    private final JdbcTemplate db;
    private final ObjectMapper mapper;
    private final GameEventBroadcaster events;
    @Value("${app.quizzes.authoring-enabled:false}") private boolean enabled;

    public boolean authoringEnabled(UUID gameId) {
        access.ensureCurrentUserCanAccessGame(gameId);
        return enabled;
    }

    public static class Precondition extends RuntimeException {}
    public Game lock(UUID gameId) {
        return games.findByIdForUpdate(gameId).orElseThrow(QuizCatalog::missing);
    }
    static ResourceNotFoundException missing() { return new ResourceNotFoundException("Quiz unavailable"); }
    static ConflictException conflict(ErrorCode code) { return new ConflictException(code.name(), code); }
    boolean exists(String select, Object... args) {
        return Boolean.TRUE.equals(db.queryForObject("select exists(" + select + ")", Boolean.class, args));
    }
    String json(Object value) {
        try { return mapper.writeValueAsString(value); }
        catch (JsonProcessingException ex) { throw new IllegalStateException("Invalid quiz record", ex); }
    }
    <T> List<T> list(String json, Class<T> type) {
        try { return mapper.readValue(json, mapper.getTypeFactory().constructCollectionType(List.class, type)); }
        catch (JsonProcessingException ex) { throw new IllegalStateException("Invalid stored quiz record", ex); }
    }
    public Ref ref(UUID challengeId) {
        return db.query("select id,revision_id from base_quizzes where challenge_id=? and detached_at is null",
                (row, index) -> new Ref(row.getObject(1,UUID.class),row.getObject(2,UUID.class)), challengeId).stream().findFirst().orElse(null);
    }
    public Map<UUID,Ref> refs(UUID gameId) {
        Map<UUID,Ref> result = new HashMap<>();
        db.query("select challenge_id,id,revision_id from base_quizzes where game_id=? and detached_at is null",row -> {
            result.put(row.getObject(1,UUID.class),new Ref(row.getObject(2,UUID.class),row.getObject(3,UUID.class)));
        },gameId);
        return result;
    }
    public void guardDeletion(UUID gameId, UUID baseId, UUID challengeId) {
        if (exists("""
                select 1 from base_quizzes q where q.game_id=? and (q.base_id=? or q.challenge_id=?)
                and (q.detached_at is null or exists(select 1 from base_quiz_runs r where r.quiz_id=q.id))
                """,gameId,baseId,challengeId)) throw conflict(ErrorCode.QUIZ_ATTEMPT_REQUIRED);
    }
    public void guardPair(UUID gameId, UUID baseId, UUID challengeId, boolean allowExact) {
        if (exists("select 1 from base_quizzes where game_id=? and detached_at is null and (base_id=? or challenge_id=?) " +
                (allowExact ? "and not(base_id is not distinct from ? and challenge_id is not distinct from ?)" : ""),
                allowExact ? new Object[]{gameId,baseId,challengeId,baseId,challengeId} : new Object[]{gameId,baseId,challengeId}))
            throw conflict(ErrorCode.QUIZ_ATTEMPT_REQUIRED);
    }
    public Portable portable(UUID gameId, UUID challengeId, Map<UUID,String> hostIds) {
        var base = db.queryForList("select base_id from base_quizzes where game_id=? and challenge_id=? and detached_at is null",UUID.class,gameId,challengeId);
        if (base.isEmpty()) return null;
        var quiz = current(gameId,base.get(0));
        for (var question : quiz.questions()) require(question.image()==null || shared(gameId,question.image()),"Replace the unshared quiz image before exporting");
        return new Portable(hostIds.get(quiz.baseId()),quiz.minPassMarks(),quiz.questions());
    }
    public boolean shared(UUID gameId, Image image) {
        return image != null && resources.findById(image.resourceId()).filter(resource -> resource.getGame() != null
                && gameId.equals(resource.getGame().getId()) && Boolean.TRUE.equals(resource.getSharedWithPlayers())
                && resource.getType() == ResourceType.file && resource.getContentType() != null
                && Set.of("image/png","image/jpeg","image/webp","image/gif","image/avif").contains(resource.getContentType())).isPresent();
    }
    Optional<Definition> find(UUID gameId, UUID baseId) {
        return db.query("""
                select q.id,q.base_id,q.challenge_id,r.id,r.min_pass_marks,r.questions from base_quizzes q
                join base_quiz_revisions r on q.revision_id=r.id where q.game_id=? and q.base_id=? and q.detached_at is null
                """, (row,index) -> new Definition(row.getObject(1,UUID.class),row.getObject(2,UUID.class),row.getObject(3,UUID.class),
                row.getObject(4,UUID.class),row.getInt(5),list(row.getString(6),Question.class)),gameId,baseId).stream().findFirst();
    }
    Definition current(UUID gameId, UUID baseId) { return find(gameId,baseId).orElseThrow(QuizCatalog::missing); }
    @Transactional(readOnly=true)
    public OperatorDefinition operatorRead(UUID gameId, UUID baseId) {
        Game game = access.getAccessibleGame(gameId);
        return new OperatorDefinition(current(gameId,baseId), editsLocked(game,baseId));
    }
    @Transactional
    public Write<Definition> save(UUID gameId, UUID baseId, Config config, String match, String noneMatch) {
        Game game = lock(gameId);
        access.ensureCurrentUserCanAccessGame(game);
        if (!enabled) throw new ForbiddenException("Quiz authoring is disabled");
        editable(game,baseId);
        var previous = find(gameId,baseId);
        if (previous.isEmpty() ? !"*".equals(noneMatch) || match != null : !etag(previous.get()).equals(match) || noneMatch != null) throw new Precondition();
        require(json(config).getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= 262144, "Quiz exceeds 256 KiB");
        var questions = QuizGrading.validate(config);
        for (var question : questions) require(question.image() == null || shared(gameId,question.image()), "Replace the image with a shared image from this game");
        require(exists("""
                select 1 from bases b join challenges c on c.id=b.fixed_challenge_id where b.id=? and b.game_id=? and c.game_id=?
                  and c.id=? and c.answer_type='text' and not coalesce(c.auto_validate,false)
                """, baseId,gameId,gameId,config.challengeId()), "Quiz requires this base's fixed text challenge");
        Challenge host = entities.find(Challenge.class,config.challengeId());
        require(host.getCorrectAnswer() == null || host.getCorrectAnswer().isEmpty(), "Remove the host challenge answer key first");
        require(!exists("select 1 from bases where fixed_challenge_id=? and id<>?", config.challengeId(),baseId), "Challenge is used at another base");
        guardPair(gameId,baseId,config.challengeId(),true);
        require(!exists("select 1 from assignments where (base_id=? or challenge_id=?) and not(base_id=? and challenge_id=?)",
                baseId,config.challengeId(),baseId,config.challengeId()), "Conflicting quiz assignment");
        UUID quizId = previous.map(Definition::quizId).orElseGet(UUID::randomUUID), revision = UUID.randomUUID();
        if (previous.isEmpty()) db.update("insert into base_quizzes(id,game_id,base_id,challenge_id,revision_id) values(?,?,?,?,?)",quizId,gameId,baseId,config.challengeId(),revision);
        db.update("insert into base_quiz_revisions(id,quiz_id,min_pass_marks,questions,created_by) values(?,?,?,?::jsonb,?)",
                revision,quizId,config.minPassMarks(),json(questions),SecurityUtils.getCurrentUser().getId());
        if (previous.isPresent()) db.update("update base_quizzes set revision_id=? where id=?",revision,quizId);
        events.broadcastGameConfig(gameId,"quizzes","updated");
        return new Write<>(new Definition(quizId,baseId,config.challengeId(),revision,config.minPassMarks(),questions),previous.isPresent());
    }
    @Transactional
    public void detach(UUID gameId, UUID baseId, String match) {
        Game game = lock(gameId);
        access.ensureCurrentUserCanAccessGame(game);
        editable(game,baseId);
        var quiz = current(gameId,baseId);
        if (!etag(quiz).equals(match)) throw new Precondition();
        db.update("update base_quizzes set detached_at=now() where id=?",quiz.quizId());
        events.broadcastGameConfig(gameId,"quizzes","detached");
    }
    static String etag(Definition definition) { return "\"" + definition.revisionId() + "\""; }
    private void editable(Game game, UUID baseId) {
        if (editsLocked(game,baseId)) throw conflict(ErrorCode.QUIZ_CLOSED);
    }
    private boolean editsLocked(Game game, UUID baseId) {
        return game.getStatus()!=GameStatus.setup || exists("select 1 from check_ins where base_id=? and not archived",baseId)
                || exists("select 1 from submissions where base_id=? and not archived",baseId)
                || exists("select 1 from base_quiz_runs r join base_quizzes q on r.quiz_id=q.id where r.run_id=? and q.base_id=?",game.getQuizRunId(),baseId);
    }
}
