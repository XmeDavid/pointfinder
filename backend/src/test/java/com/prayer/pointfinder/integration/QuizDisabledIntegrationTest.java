package com.prayer.pointfinder.integration;

import com.prayer.pointfinder.IntegrationTestBase;
import com.prayer.pointfinder.entity.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class QuizDisabledIntegrationTest extends IntegrationTestBase {
    @Test void authoringIsOffByDefault() {
        var owner = createOperator("quiz-disabled-"+UUID.randomUUID()+"@test.com","Password1");
        var game = createGame(owner,"Disabled",GameStatus.setup);
        var base = createBase(game,"Start"); var host = createChallenge(game,"Host",AnswerType.text,1);
        base.setFixedChallenge(host); baseRepository.save(base);
        var headers = headersWithAuth(operatorAuthHeader(owner)); headers.setIfNoneMatch("*");
        var path = "/api/games/"+game.getId()+"/bases/"+base.getId()+"/quiz";
        var body = Map.of("challengeId",host.getId(),"minPassMarks",1,"questions",List.of());
        assertEquals(Map.of("authoringEnabled",false),restTemplate.exchange("/api/games/"+game.getId()+"/quizzes/capabilities",HttpMethod.GET,new HttpEntity<>(headers),Map.class).getBody());
        assertEquals(403,restTemplate.exchange(path,HttpMethod.PUT,new HttpEntity<>(body,headers),String.class).getStatusCode().value());
        assertEquals(404,restTemplate.exchange(path,HttpMethod.GET,new HttpEntity<>(headers),String.class).getStatusCode().value());
    }
}
