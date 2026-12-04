package com.prayer.pointfinder.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
import java.util.stream.StreamSupport;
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
        assertFalse(expect(200,call(GET,operatorQuiz,operator,null)).required("editsLocked").asBoolean());
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","live")));
        stage = stages.save(Stage.builder().game(game).name("Next").orderIndex(1).transitionType(TransitionType.trigger).triggerBaseId(base.getId()).isActive(false).build());
        var check = expect(200,call(POST,playerQuiz.replace("/quiz","/check-in"),phone,checkInRequestFor(base)));
        assertEquals(revision,check.at("/challenge/quizRef/revisionId").asText());
    }
    private String shortId() { return UUID.randomUUID().toString().substring(0,5); }
    @Test void onlyGameOperatorsCanReadTheAuthoringCapability() {
        var path = gamePath + "/quizzes/capabilities";
        assertTrue(expect(200,call(GET,path,operator,null)).path("authoringEnabled").asBoolean());
        var outsider = createOperator("other-"+UUID.randomUUID()+"@test.com","Password1");
        expect(403,call(GET,path,headersWithAuth(operatorAuthHeader(outsider)),null));
    }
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

    @Test void checkingInToAQuizHostWithNoLegacyAnswerDoesNotCompleteItsQuiz() {
        challenge.setAnswerType(AnswerType.none);
        challengeRepository.save(challenge);
        var visit = expect(200,call(POST,playerQuiz.replace("/quiz","/check-in"),secondPhone,checkInRequestFor(base)));
        assertEquals(revision,visit.at("/challenge/quizRef/revisionId").asText());
        assertTrue(submissionRepository.findByTeamIdAndChallengeIdAndBaseId(team.getId(),challenge.getId(),base.getId()).isEmpty());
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
        var offline = finalizeBody(false,1);
        var late = expect(201,call(POST,playerQuiz+"/attempts",secondPhone,offline));
        assertTrue(late.path("duplicate").asBoolean());
        assertTrue(late.path("completionSubmissionId").isNull());
        assertEquals(late,expect(200,call(POST,playerQuiz+"/attempts",secondPhone,offline)));
        assertEquals(2,expect(200,call(GET,teamQuiz+"/attempts",operator,null)).path("items").size());
        assertEquals(1,sql("select used from base_quiz_runs where team_id=?"));
        assertEquals(1,sql("select count(*) from submissions where team_id=? and not archived and points=40"));
        assertEquals(0,sql("select sum(amount) from xp_awards where team_id=?"));
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","setup","resetProgress",true)));
        assertFalse(stages.findById(stage.getId()).orElseThrow().getIsActive());
        assertEquals("QUIZ_RUN_STALE",expect(409,call(POST,playerQuiz+"/attempts",phone,body)).path("code").asText());
    }
    @Test void endedGameDoesNotConsumeAnOutstandingRetry() {
        expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(false,1)));
        expect(201,call(POST,teamQuiz+"/retry-grants",operator,action(2)));
        var draft = finalizeBody(true,field().at("/team/slotVersion").asLong());
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","ended")));
        assertEquals("QUIZ_CLOSED",expect(409,call(POST,playerQuiz+"/attempts",phone,draft)).path("code").asText());
        assertEquals(1,sql("select count(*) from base_quiz_attempts where team_id=?"));
    }

    @ParameterizedTest @ValueSource(booleans={false,true}) void retainedSetupKeepsAnswersWithoutCountingThem(boolean retryGranted) {
        var counted = finalizeBody(false,1);
        var offline = finalizeBody(true,1);
        var receipt = expect(201,call(POST,playerQuiz+"/attempts",phone,counted));
        if (retryGranted) expect(201,call(POST,teamQuiz+"/retry-grants",operator,action(2)));
        long latest = field().at("/team/slotVersion").asLong();
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","ended")));
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","setup","resetProgress",false)));

        if (retryGranted) assertEquals("QUIZ_CLOSED",expect(409,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,latest))).get("code").asText());
        assertTrue(expect(200,call(GET,operatorQuiz,operator,null)).required("editsLocked").asBoolean());
        assertEquals(receipt,expect(200,call(POST,playerQuiz+"/attempts",phone,counted)));
        var late = expect(201,call(POST,playerQuiz+"/attempts",secondPhone,offline));
        assertTrue(late.get("duplicate").asBoolean());
        assertTrue(late.get("completionSubmissionId").isNull());
        assertEquals(late,expect(200,call(POST,playerQuiz+"/attempts",secondPhone,offline)));
        var attempts = expect(200,call(GET,teamQuiz+"/attempts",operator,null)).get("items");
        assertEquals(2,attempts.size());
        var stored = StreamSupport.stream(attempts.spliterator(),false)
                .filter(attempt -> late.get("attemptId").equals(attempt.get("attemptId"))).findFirst().orElseThrow();
        assertFalse(stored.get("counted").asBoolean());
        assertTrue(stored.get("passed").asBoolean());
        var answers = stored.get("questions");
        assertEquals(Set.of(first.toString(),second.toString()),new HashSet<>(answers.findValuesAsText("questionId")));
        for (var answer : answers) {
            assertEquals(1,answer.get("selectedOptionIds").size());
            assertEquals("a",answer.at("/selectedOptionIds/0").asText());
        }
        assertEquals(1,sql("select used from base_quiz_runs where team_id=?"));
        rewards(false);
    }

    @Test void informationalEditKeepsTheIssuedRetryButAdvancesTheOperatorVersion() {
        expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(false,1)));
        var duplicate = expect(201,call(POST,playerQuiz+"/attempts",secondPhone,finalizeBody(false,1)));
        expect(201,call(POST,teamQuiz+"/retry-grants",operator,action(2)));
        long issued = field().at("/team/slotVersion").asLong();
        String route = teamQuiz+"/attempts/"+duplicate.get("attemptId").asText();
        expect(201,call(POST,route+"/pass",operator,action(3)));
        expect(409,call(POST,route+"/fail",operator,action(3)));
        assertEquals(issued,field().at("/team/slotVersion").asLong());
        assertFalse(expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,issued))).get("duplicate").asBoolean());
        assertEquals(2,sql("select used from base_quiz_runs where team_id=?"));
        rewards(true);
    }

    @ParameterizedTest @ValueSource(booleans={false,true}) void retryDeliveryAndSwapKeepBothAnswerSets(boolean swapFirst) {
        expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(false,1)));
        var duplicate = expect(201,call(POST,playerQuiz+"/attempts",secondPhone,finalizeBody(true,1)));
        expect(201,call(POST,teamQuiz+"/retry-grants",operator,action(2)));
        long issued = field().at("/team/slotVersion").asLong();
        String route = teamQuiz+"/attempts/"+duplicate.get("attemptId").asText();
        var draft = finalizeBody(false,issued);
        if (swapFirst) expect(201,call(POST,route+"/swap",operator,action(3)));
        var receipt = expect(201,call(POST,playerQuiz+"/attempts",phone,draft));
        assertEquals(swapFirst,receipt.get("duplicate").asBoolean());
        if (!swapFirst) expect(201,call(POST,route+"/swap",operator,action(4)));
        assertEquals(receipt,expect(200,call(POST,playerQuiz+"/attempts",phone,draft)));
        assertEquals(3,sql("select count(*) from base_quiz_attempts where team_id=?"));
        assertEquals(swapFirst?1:2,sql("select used from base_quiz_runs where team_id=?"));
        rewards(true);
        if (swapFirst) {
            expect(201,call(POST,route+"/fail",operator,action(4)));
            long reopened = field().at("/team/slotVersion").asLong();
            assertNotEquals(issued,reopened);
            assertTrue(expect(201,call(POST,playerQuiz+"/attempts",secondPhone,finalizeBody(true,issued))).get("duplicate").asBoolean());
            expect(409,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,4)));
            assertFalse(expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,reopened))).get("duplicate").asBoolean());
        }
    }

    @Test void reopenedQuizCannotDebitSettledXpTwice() {
        var pass = expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,1)));
        int baseXp = netBaseXp();
        String route = teamQuiz+"/attempts/"+pass.get("attemptId").asText();
        String total = "select sum(amount) from xp_awards where team_id=?";
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","ended")));
        assertEquals(0,sql(total));
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","setup","resetProgress",false)));
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","live")));
        expect(201,call(POST,route+"/fail",operator,action(2)));
        assertEquals(0,sql(total));
        expect(201,call(POST,route+"/pass",operator,action(3)));
        assertEquals(baseXp,sql(total));
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","ended")));
        assertEquals(0,sql(total));
    }

    @Test void liveOverridePreservesCheckInsAndAnotherBasesCompletion() {
        var pass = expect(201,call(POST,playerQuiz+"/attempts",phone,finalizeBody(true,1)));
        int quizXp = netBaseXp();
        var ordinary = createBase(game,"Other base");
        var riddle = createChallenge(game,"Riddle",AnswerType.text,4);
        riddle.setAutoValidate(true); riddle.setCorrectAnswer(List.of("seven"));
        ordinary.setFixedChallenge(challengeRepository.save(riddle)); baseRepository.save(ordinary);
        var playerRoot = "/api/player/games/"+game.getId();
        expect(200,call(POST,playerRoot+"/bases/"+ordinary.getId()+"/check-in",phone,checkInRequestFor(ordinary)));
        var answer = expect(201,call(POST,playerRoot+"/submissions",phone,Map.of("baseId",ordinary.getId(),"challengeId",riddle.getId(),"answer","seven")));
        assertFalse(answer.has("points"));
        assertEquals(2*quizXp,netBaseXp());
        var checkIns = sql("select sum(amount) from xp_awards where team_id=? and kind='check_in'");
        expect(201,call(POST,teamQuiz+"/attempts/"+pass.get("attemptId").asText()+"/fail",operator,action(2)));
        assertEquals(quizXp,netBaseXp());
        assertEquals(quizXp+checkIns,sql("select sum(amount) from xp_awards where team_id=?"));
        assertEquals(1,sql("select count(*) from submissions where team_id=? and not archived and points=4"));
    }

    @Test void importRequiresVersionAndQuizContentToAgree() {
        var file = (ObjectNode)expect(200,call(GET,gamePath+"/export",operator,null));
        file.put("exportVersion","1.0");
        expect(400,call(POST,"/api/games/import",operator,Map.of("gameData",file)));
        file.put("exportVersion","1.1");
        assertNotNull(((ObjectNode)file.at("/challenges/0")).remove("quiz"));
        assertQuizBackupRejected(file);
        assertNotNull(file.remove("quizHostChallengeTempIds"));
        assertQuizBackupRejected(file);
        file.put("exportVersion","1.0");
        var restored = expect(201,call(POST,"/api/games/import",operator,Map.of("gameData",file)));
        var legacy = expect(200,call(GET,"/api/games/"+restored.get("id").asText()+"/export",operator,null));
        assertEquals("1.0",legacy.get("exportVersion").asText());
        assertFalse(legacy.has("quizHostChallengeTempIds"));
    }

    @Test void twoQuizHostsCannotBeRestoredWithOneDefinition() {
        var source = createGame(game.getCreatedBy(),"Two quizzes",GameStatus.setup);
        String root = "/api/games/"+source.getId();
        var create = new HttpHeaders(); create.putAll(operator); create.setIfNoneMatch("*");
        for (String title : List.of("North","South")) {
            var station = createBase(source,title);
            var host = createChallenge(source,title,AnswerType.text,4);
            station.setFixedChallenge(host); baseRepository.save(station);
            expect(201,call(PUT,root+"/bases/"+station.getId()+"/quiz",create,Map.of("challengeId",host.getId(),
                    "minPassMarks",2,"questions",List.of(question(first),question(second)))));
        }
        createChallenge(source,"Ordinary text",AnswerType.text,1);
        var file = (ObjectNode)expect(200,call(GET,root+"/export",operator,null));
        var hosts = file.get("challenges").findParents("quiz");
        assertEquals(2,hosts.size());
        String north = hosts.get(0).get("tempId").asText(), south = hosts.get(1).get("tempId").asText();
        var marker = file.get("quizHostChallengeTempIds");
        assertEquals(Set.of(north,south),Set.of(marker.get(0).asText(),marker.get(1).asText()));
        assertEquals(2,marker.size());
        file.putArray("quizHostChallengeTempIds").add(south).add(north);
        var restored = expect(201,call(POST,"/api/games/import",operator,Map.of("gameData",file)));
        var intact = expect(200,call(GET,"/api/games/"+restored.get("id").asText()+"/export",operator,null));
        assertEquals(2,intact.get("challenges").findValues("quiz").size());

        ((ObjectNode)hosts.get(0)).remove("quiz");
        assertQuizBackupRejected(file);
    }

    private void assertQuizBackupRejected(ObjectNode file) {
        long gamesBefore = gameRepository.count();
        var error = expect(400,call(POST,"/api/games/import",operator,Map.of("gameData",file)));
        assertTrue(error.get("message").asText().contains("Export the original game again"));
        assertEquals(gamesBefore,gameRepository.count());
    }

    @ParameterizedTest @ValueSource(strings={"weight","minPassMarks"}) void fractionalMarksRejectedOnBothWireBoundaries(String field) {
        var config = (ObjectNode)expect(200,call(GET,gamePath+"/export",operator,null)).at("/challenges/0/quiz");
        var fresh = createGame(game.getCreatedBy(),"Authoring",GameStatus.setup);
        var station = createBase(fresh,"B");
        var host = createChallenge(fresh,"Host",AnswerType.text,4);
        station.setFixedChallenge(host); baseRepository.save(station);
        var headers = new HttpHeaders(); headers.putAll(operator); headers.setIfNoneMatch("*");
        config.remove("hostBaseTempId"); config.put("challengeId",host.getId().toString());
        ObjectNode file = (ObjectNode)expect(200,call(GET,gamePath+"/export",operator,null));
        for (var quiz : List.of(config,(ObjectNode)file.at("/challenges/0/quiz"))) {
            (field.equals("weight") ? (ObjectNode)quiz.at("/questions/0") : quiz).put(field,1.7);
        }
        assertAll(() -> expect(400,call(PUT,"/api/games/"+fresh.getId()+"/bases/"+station.getId()+"/quiz",headers,config)),
                  () -> expect(400,call(POST,"/api/games/import",operator,Map.of("gameData",file))));
    }

    @Test void replayedChallengeCreateSurvivesQuizAttachment() {
        var fresh = createGame(game.getCreatedBy(),"Replay",GameStatus.setup);
        var station = createBase(fresh,"B");
        String path = "/api/games/"+fresh.getId();
        var request = new HashMap<>(Map.<String,Object>of("title","Host","answerType","text","points",4,"fixedBaseId",station.getId(),"idempotencyKey",UUID.randomUUID()));
        var original = expect(201,call(POST,path+"/challenges",operator,request));
        var create = new HttpHeaders(); create.putAll(operator); create.setIfNoneMatch("*");
        expect(201,call(PUT,path+"/bases/"+station.getId()+"/quiz",create,Map.of("challengeId",original.get("id"),"minPassMarks",2,"questions",List.of(question(first),question(second)))));
        assertEquals(original.get("id"),expect(201,call(POST,path+"/challenges",operator,request)).get("id"));
        request.put("idempotencyKey",UUID.randomUUID());
        expect(409,call(POST,path+"/challenges",operator,request));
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
        assertEquals(game.getQuizRunId().toString(),detail.path("runId").asText());
        long reviewedSlot = detail.path("slotVersion").asLong();
        assertEquals(2,reviewedSlot);
        var swap = action(reviewedSlot); String route = teamQuiz+"/attempts/"+duplicate.get("attemptId").asText()+"/swap";
        assertEquals(expect(201,call(POST,route,operator,swap)),expect(200,call(POST,route,operator,swap)));
        var staleOverride = expect(409,call(POST,teamQuiz+"/attempts/"+duplicate.get("attemptId").asText()+(firstPassed?"/pass":"/fail"),operator,action(reviewedSlot)));
        assertEquals("QUIZ_SLOT_STALE",staleOverride.path("code").asText());
        assertEquals(3,expect(200,call(GET,teamQuiz+"/attempts?limit=1",operator,null)).path("slotVersion").asLong());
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
    @Test void quizHostCountsOnceAndStaysAtItsBaseWhenLaunchingAgain() {
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","ended")));
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","setup","resetProgress",false)));
        var extraBase = createBase(game,"Second stop");
        var readiness = expect(200,call(GET,gamePath+"/readiness",operator,null));
        assertEquals("challengeCount", readiness.at("/issues/0/code").asText());
        assertEquals("challengeCount", expect(400,call(PATCH,gamePath+"/status",operator,Map.of("status","live")))
                .at("/errors/readinessCode").asText());
        var other = createChallenge(game,"Another clue",AnswerType.text,1);
        assertTrue(expect(200,call(GET,gamePath+"/readiness",operator,null)).required("issues").isEmpty());
        expect(200,call(PATCH,gamePath+"/status",operator,Map.of("status","live")));
        var rows = assignmentRepository.findByGameIdWithRelations(game.getId());
        assertEquals(4, rows.size());
        for (var row : rows) {
            UUID expected = row.getBase().getId().equals(extraBase.getId()) ? other.getId() : challenge.getId();
            assertEquals(expected, row.getChallenge().getId());
        }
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
