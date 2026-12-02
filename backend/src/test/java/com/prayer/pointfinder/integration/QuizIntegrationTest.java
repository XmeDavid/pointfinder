package com.prayer.pointfinder.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.repository.StageRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.http.HttpMethod.*;

@TestPropertySource(properties="app.quizzes.authoring-enabled=true")
class QuizIntegrationTest extends IntegrationTestBase {
    @Autowired JdbcTemplate db;
    @Autowired StageRepository stages;
    private Game game;
    private Base base;
    private Team team;
    private Challenge challenge;
    private HttpHeaders operator, phone, secondPhone;
    private String gamePath, operatorQuiz, playerQuiz, teamQuiz, revision;
    private Stage stage;
    private final UUID first = UUID.randomUUID(), second = UUID.randomUUID();

    @BeforeEach void setupQuiz() {
        User owner = createOperator("quiz-"+UUID.randomUUID()+"@test.com","Password1");
        operator = headersWithAuth(operatorAuthHeader(owner));
        game = createGame(owner,"Quiz",GameStatus.setup);
        game.setUnlockTrigger(UnlockTrigger.COMPLETED);
        game = gameRepository.save(game);
        base = createBase(game,"Start"); challenge = createChallenge(game,"Quiz host",AnswerType.text,40);
        base.setFixedChallenge(challenge); baseRepository.save(base);
        team = createTeam(game,"One","QA"+shortId());
        createTeam(game,"Two","QB"+shortId());
        phone = headersWithAuth(playerAuthHeader(createPlayer(team,"First","phone-"+UUID.randomUUID())));
        secondPhone = headersWithAuth(playerAuthHeader(createPlayer(team,"Second","phone-"+UUID.randomUUID())));
        gamePath = "/api/games/"+game.getId(); operatorQuiz = gamePath+"/bases/"+base.getId()+"/quiz";
        playerQuiz = operatorQuiz.replace("/api/games/","/api/player/games/");
        teamQuiz = gamePath+"/teams/"+team.getId()+"/bases/"+base.getId()+"/quiz";
        var create = new HttpHeaders(); create.putAll(operator); create.setIfNoneMatch("*");
        var saved = expect(201,call(PUT,operatorQuiz,create,Map.of("challengeId",challenge.getId(),"minPassMarks",2,"questions",List.of(question(first),question(second)))));
        revision = saved.path("revisionId").asText();
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","live")));
        stage = stages.save(Stage.builder().game(game).name("Next").orderIndex(1).transitionType(TransitionType.trigger).triggerBaseId(base.getId()).isActive(false).build());
        var check = expect(200,call(POST,playerQuiz.replace("/quiz","/check-in"),phone,checkInRequestFor(base)));
        assertEquals(revision,check.at("/challenge/quizRef/revisionId").asText());
    }
    private String shortId() { return UUID.randomUUID().toString().substring(0,5); }
    private Map<String,Object> question(UUID id) {
        return Map.of("id",id,"promptHtml","<p>Choose</p>","kind","single_choice","weight",1,"options",List.of(
                Map.of("id","a","text","A","correct",true),Map.of("id","b","text","B","correct",false)));
    }
    private ResponseEntity<JsonNode> call(HttpMethod method,String path,HttpHeaders headers,Object body) {
        return restTemplate.exchange(path,method,new HttpEntity<>(body,headers),JsonNode.class);
    }
    private JsonNode expect(int status,ResponseEntity<JsonNode> response) {
        assertEquals(status,response.getStatusCode().value(),String.valueOf(response.getBody())); return response.getBody();
    }
    private Map<String,Object> finalizeBody(boolean pass,long slot) {
        return Map.of("challengeId",challenge.getId(),"idempotencyKey",UUID.randomUUID(),"runId",game.getQuizRunId(),"revisionId",revision,"expectedSlotVersion",slot,
                "answers",List.of(Map.of("questionId",first,"selectedOptionIds",List.of("a")),Map.of("questionId",second,"selectedOptionIds",List.of(pass?"a":"b"))));
    }
    private Map<String,Object> action(long slot) {
        return Map.of("requestKey",UUID.randomUUID(),"runId",game.getQuizRunId(),"expectedSlotVersion",slot,"reason","Verified in person");
    }
    private JsonNode field() { return expect(200,call(GET,playerQuiz,phone,null)); }
    private int sql(String query) { return db.queryForObject(query,Integer.class,team.getId()); }
    private int netBaseXp() { return sql("select coalesce(sum(amount),0) from xp_awards where team_id=? and (kind='base_completed' or adjusts_award_id is not null)"); }
    private void rewards(boolean awarded) {
        assertEquals(awarded?1:0,sql("select count(*) from submissions where team_id=? and quiz_run_id is not null and not archived"));
        int memberXp = com.prayer.pointfinder.xp.XpLevels.apply(5,com.prayer.pointfinder.xp.XpLevels.factorForLevel(0));
        assertEquals(awarded?2*memberXp:0,netBaseXp());
        var board = expect(200,call(GET,gamePath+"/monitoring/leaderboard",operator,null));
        assertTrue(board.findValuesAsText("teamId").contains(team.getId().toString()));
        for (var row : board) if (team.getId().toString().equals(row.path("teamId").asText())) {
            assertEquals(awarded?40:0,row.get("points").asInt()); assertEquals(awarded?1:0,row.get("completedChallenges").asInt());
        }
        assertEquals(awarded,stages.findById(stage.getId()).orElseThrow().getIsActive());
    }

    @Test void exactReplaySurvivesEndButNotErasure() {
        var body = finalizeBody(true,1);
        var original = expect(201,call(POST,playerQuiz+"/attempts",phone,body));
        assertEquals(original,expect(200,call(POST,playerQuiz+"/attempts",phone,body)));
        assertEquals("QUIZ_KEY_REUSED",expect(409,call(POST,playerQuiz+"/attempts",secondPhone,body)).path("code").asText());
        var altered = new HashMap<>(body); altered.put("answers",finalizeBody(false,1).get("answers"));
        assertEquals("QUIZ_KEY_REUSED",expect(409,call(POST,playerQuiz+"/attempts",phone,altered)).path("code").asText());
        rewards(true);
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","ended")));
        assertEquals(original,expect(200,call(POST,playerQuiz+"/attempts",phone,body)));
        expect(409,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,1)));
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","setup","resetProgress",true)));
        assertFalse(stages.findById(stage.getId()).orElseThrow().getIsActive());
        assertEquals("QUIZ_RUN_STALE",expect(409,call(POST,playerQuiz+"/attempts",phone,body)).path("code").asText());
    }
    @ParameterizedTest @ValueSource(booleans={false,true}) void firstCountsLaterFinalizedAttemptIsPreservedAndCanReplaceIt(boolean firstPassed) {
        var firstBody = finalizeBody(firstPassed,1); var duplicateBody = finalizeBody(!firstPassed,1);
        var original = expect(201,call(POST,playerQuiz+"/attempts",phone,firstBody));
        var duplicate = expect(201,call(POST,playerQuiz+"/attempts",secondPhone,duplicateBody));
        assertEquals("duplicate",duplicate.get("outcome").asText()); assertTrue(duplicate.get("completionSubmissionId").isNull());
        assertEquals(2,sql("select count(*) from base_quiz_attempts where team_id=?"));
        assertEquals(1,sql("select used from base_quiz_runs where team_id=?")); rewards(firstPassed);
        var detail = expect(200,call(GET,teamQuiz+"/attempts",operator,null));
        assertEquals(2,detail.path("items").size()); assertTrue(detail.path("definition").toString().contains("correct"));
        var swap = action(2); String route = teamQuiz+"/attempts/"+duplicate.get("attemptId").asText()+"/swap";
        assertEquals(expect(201,call(POST,route,operator,swap)),expect(200,call(POST,route,operator,swap)));
        rewards(!firstPassed);
        assertEquals(original,expect(200,call(POST,playerQuiz+"/attempts",phone,firstBody)));
        assertEquals(duplicate,expect(200,call(POST,playerQuiz+"/attempts",secondPhone,duplicateBody)));
        assertEquals(1,sql("select count(*) from base_quiz_attempts where team_id=? and counted"));
    }
    @Test void retryAndOverrideReverseAndRestoreOnlyThisCompletion() {
        expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(false,1)));
        var grant = action(2); String grants = teamQuiz+"/retry-grants";
        assertEquals(expect(201,call(POST,grants,operator,grant)),expect(200,call(POST,grants,operator,grant)));
        expect(409,call(POST,grants,operator,action(2)));
        var pass = expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,3)));
        rewards(true);
        String attempt = teamQuiz+"/attempts/"+pass.get("attemptId").asText();
        expect(201,call(POST,attempt+"/fail",operator,action(4))); rewards(false);
        assertEquals("exhausted",field().at("/team/state").asText());
        assertEquals(2,sql("select count(*) from xp_awards where team_id=? and kind='check_in'"));
        expect(201,call(POST,attempt+"/pass",operator,action(5))); rewards(true);
        assertEquals(1,sql("select count(*) from submissions where team_id=? and quiz_run_id is not null"));
    }
    @Test void passAndRescueInSeparateRequestsNeverCreateTwoAwards() throws Exception {
        var start = new CyclicBarrier(2); var workers = Executors.newFixedThreadPool(2);
        try {
            var pass = workers.submit(()->{ start.await(5,TimeUnit.SECONDS); return call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,1)); });
            var rescue = workers.submit(()->{ start.await(5,TimeUnit.SECONDS); return call(POST,teamQuiz.replace("/quiz","/mark-completed"),operator,
                    Map.of("challengeId",challenge.getId(),"quizRunId",game.getQuizRunId(),"expectedQuizSlotVersion",1,"reason","Observed")); });
            var receipt = expect(201,pass.get(20,TimeUnit.SECONDS)); var decision = rescue.get(20,TimeUnit.SECONDS);
            if (receipt.get("duplicate").asBoolean()) { expect(201,decision); assertEquals("rescued",field().at("/team/state").asText()); }
            else { expect(409,decision); assertEquals("passed",field().at("/team/state").asText()); }
            rewards(true);
        } finally { workers.shutdownNow(); }
    }
    @Test void fencesRolesGamesTeamsAndLegacyWritersAndDoesNotExposeKeys() {
        assertFalse(field().toString().matches(".*\"(correct|weight|minPassMarks|points|earnedMarks)\".*"));
        expect(403,call(GET,operatorQuiz,phone,null)); expect(403,call(GET,playerQuiz,operator,null));
        var stranger = createOperator("stranger-"+shortId()+"@test.com","Password1");
        expect(403,call(GET,operatorQuiz,headersWithAuth(operatorAuthHeader(stranger)),null));
        var foreignGame = createGame(stranger,"Other",GameStatus.live); var foreignTeam = createTeam(foreignGame,"Other","FF"+shortId());
        expect(404,call(GET,teamQuiz.replace(team.getId().toString(),foreignTeam.getId().toString())+"/attempts",operator,null));
        expect(404,call(GET,playerQuiz,headersWithAuth(playerAuthHeader(createPlayer(foreignTeam,"Other","other-"+shortId()))),null));
        var unvisited = createTeam(game,"Unvisited","UU"+shortId());
        expect(404,call(POST,playerQuiz+"/attempts",headersWithAuth(playerAuthHeader(createPlayer(unvisited,"Scout","scout-"+shortId()))),finalizeBody(true,1)));
        expect(409,call(POST,"/api/player/games/"+game.getId()+"/submissions",phone,Map.of("baseId",base.getId(),"challengeId",challenge.getId(),"answer","done")));
        var invalid = new HashMap<>(finalizeBody(true,1)); invalid.put("answers",List.of());
        expect(400,call(POST,playerQuiz+"/attempts",phone,invalid)); assertEquals(0,sql("select count(*) from base_quiz_runs where team_id=?"));
        var receipt = expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,1)));
        expect(409,call(PATCH,gamePath+"/submissions/"+receipt.get("completionSubmissionId").asText()+"/review",operator,Map.of("status","rejected")));
        rewards(true);
    }
    @Test void roundTripCopiesOnlyDefinition() {
        expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,1)));
        var exported = expect(200,call(GET,gamePath+"/export",operator,null));
        assertEquals("1.1",exported.get("exportVersion").asText());
        assertFalse(exported.toString().contains(game.getQuizRunId().toString()));
        var imported = expect(201,call(POST,"/api/games/import",operator,Map.of("gameData",exported)));
        var copy = expect(200,call(GET,"/api/games/"+imported.get("id").asText()+"/export",operator,null));
        assertEquals(exported.at("/challenges/0/quiz/questions"),copy.at("/challenges/0/quiz/questions"));
        assertEquals(1,sql("select count(*) from base_quiz_attempts where team_id=?"));
    }

    @Test void simultaneousPhonesKeepBothAttemptsAndConsumeOneSlot() throws Exception {
        var start = new CyclicBarrier(2);
        var workers = Executors.newFixedThreadPool(2);
        try {
            var pass = workers.submit(()->{ start.await(5,TimeUnit.SECONDS); return call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,1)); });
            var fail = workers.submit(()->{ start.await(5,TimeUnit.SECONDS); return call(POST,playerQuiz+"/attempts",secondPhone,finalizeBody(false,1)); });
            boolean passCounts = !expect(201,pass.get(20,TimeUnit.SECONDS)).path("duplicate").asBoolean();
            assertEquals(passCounts,expect(201,fail.get(20,TimeUnit.SECONDS)).path("duplicate").asBoolean());
            assertEquals(2,sql("select count(*) from base_quiz_attempts where team_id=?"));
            assertEquals(1,sql("select count(*) from base_quiz_attempts where counted and team_id=?"));
            rewards(passCounts);
        } finally { workers.shutdownNow(); }
    }
    @Test void lateDatabaseRefusalRollsBackTheWholeAwardAndItsReceipt() {
        var body = finalizeBody(true,1);
        db.execute("alter table base_quiz_attempts add constraint test_receipt_failure check (request_key <> '"+body.get("idempotencyKey")+"'::uuid)");
        try {
            expect(409,call(POST,playerQuiz+"/attempts",phone,body));
            assertEquals(0,sql("select count(*) from base_quiz_runs where team_id=?"));
            assertEquals(0,sql("select count(*) from base_quiz_attempts where team_id=?"));
            assertEquals(0,sql("select count(*) from submissions where team_id=?"));
            rewards(false);
        } finally { db.execute("alter table base_quiz_attempts drop constraint test_receipt_failure"); }
        expect(201,call(POST,playerQuiz+"/attempts",phone,body)); rewards(true);
    }
}
