package com.prayer.pointfinder.quiz;

import com.prayer.pointfinder.entity.AnswerType;
import com.prayer.pointfinder.entity.ChoiceOption;
import com.prayer.pointfinder.exception.BadRequestException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static com.prayer.pointfinder.quiz.QuizTypes.*;
import static com.prayer.pointfinder.quiz.QuizGrading.Effect.*;
import static org.junit.jupiter.api.Assertions.*;

class QuizGradingTest {
    final Question first = new Question(UUID.randomUUID(),"<p>First?</p>",null,AnswerType.single_choice,2,List.of(
            new ChoiceOption("a","A",true),new ChoiceOption("b","B",false)));
    final Question second = new Question(UUID.randomUUID(),"Second?",null,AnswerType.multiple_choice,3,List.of(
            new ChoiceOption("a","A",true),new ChoiceOption("b","B",true),new ChoiceOption("c","C",false)));
    final Definition quiz = new Definition(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),3,List.of(first,second));
    private Answer answer(Question question,String...ids) { return new Answer(question.id(),List.of(ids)); }
    @Test void scoresExactlyAtAndImmediatelyBelowThreshold() {
        var exact = QuizGrading.grade(quiz,List.of(answer(second,"b","a","a"),answer(first,"b")));
        assertTrue(exact.passed()); assertEquals(3,exact.earnedMarks()); assertEquals(5,exact.maxMarks());
        assertEquals(List.of("a","b"),exact.answers().get(1).selectedOptionIds());
        var below = QuizGrading.grade(quiz,List.of(answer(first,"a"),answer(second,"b")));
        assertFalse(below.passed()); assertEquals(2,below.earnedMarks());
    }
    @Test void rejectsInvalidDefinitionsBeforeTheyArePlayable() {
        for (int mark : List.of(0,6)) assertThrows(BadRequestException.class,()->QuizGrading.validate(new Config(quiz.challengeId(),mark,quiz.questions())));
        assertEquals(2,QuizGrading.validate(new Config(quiz.challengeId(),5,quiz.questions())).size());
        for (Question invalid : List.of(first,new Question(second.id(),"",null,second.kind(),2,second.options()),
                new Question(second.id(),"{{variable}}",null,second.kind(),2,second.options()),
                new Question(second.id(),"prompt",null,AnswerType.single_choice,3,second.options()),
                new Question(second.id(),"prompt",null,second.kind(),101,second.options()),
                new Question(second.id(),"prompt",null,second.kind(),2,List.of(new ChoiceOption("a","A",false),new ChoiceOption("b","B",false)))))
            assertThrows(BadRequestException.class,()->QuizGrading.validate(new Config(quiz.challengeId(),1,List.of(first,invalid))));
    }
    @Test void rejectsMissingRepeatedAndUnknownQuestionsAndOptions() {
        var valid = answer(first,"a");
        for (var invalid : List.of(List.of(valid),List.of(valid,valid),List.of(valid,new Answer(UUID.randomUUID(),List.of("a"))),
                List.of(valid,answer(second,"unknown")),List.of(valid,answer(second)),List.of(answer(first,"a","b"),answer(second,"a"))))
            assertThrows(BadRequestException.class,()->QuizGrading.grade(quiz,invalid));
    }
    @Test void onlyChangesRewardsWhenTheEffectiveTeamCompletionChanges() {
        assertEquals(AWARD,QuizGrading.effect(false,false,true));
        assertEquals(REVERSE,QuizGrading.effect(true,false,false));
        assertEquals(KEEP,QuizGrading.effect(true,false,true));
        assertEquals(KEEP,QuizGrading.effect(true,true,false));
        assertEquals(KEEP,QuizGrading.effect(false,false,false));
        assertEquals(AWARD,QuizGrading.effect(false,true,false));
    }
}
