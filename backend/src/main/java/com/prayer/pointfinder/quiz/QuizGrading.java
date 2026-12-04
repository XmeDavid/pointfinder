package com.prayer.pointfinder.quiz;

import com.prayer.pointfinder.dto.request.ChoiceOptionRequest;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.service.ChoiceGrading;
import org.owasp.html.HtmlPolicyBuilder;
import org.owasp.html.PolicyFactory;
import java.util.*;
import static com.prayer.pointfinder.quiz.QuizTypes.*;

public final class QuizGrading {
    private static final PolicyFactory FORMATTING = new HtmlPolicyBuilder().allowElements("p","br","strong","b","em","i","u","ol","ul","li","sub","sup").toFactory();
    private QuizGrading() {}

    public static List<Question> validate(Config config) {
        var questions = config.questions();
        require(questions != null && questions.size() >= 2 && questions.size() <= 20, "Expected 2–20 questions");
        Set<UUID> ids = new HashSet<>();
        List<Question> normalized = new ArrayList<>();
        for (Question question : questions) {
            require(question != null && question.id() != null && ids.add(question.id()), "Invalid or repeated question id");
            require(ChoiceGrading.isChoice(question.kind()) && question.weight() >= 1 && question.weight() <= 100, "Invalid question type or weight");
            String raw = question.promptHtml();
            require(text(raw, 8000) && !raw.toLowerCase(Locale.ROOT).matches("(?s).*<\\s*(?:img|audio|video|iframe|object|embed|svg|source)\\b.*"), "Invalid quiz prompt");
            String prompt = FORMATTING.sanitize(raw);
            require(text(prompt.replaceAll("<[^>]*>|&nbsp;", ""), 8000) && !prompt.contains("&#123;"), "Empty or templated quiz prompt");
            var image = question.image();
            require(image == null || image.resourceId() != null && text(image.alt(), 500), "Image needs a resource and alt text");
            require(question.options() != null && question.options().size() <= ChoiceGrading.MAX_OPTIONS, "Invalid options");
            var options = question.options().stream().map(option -> {
                require(option != null && text(option.getText(), 500) && (option.getId() == null || option.getId().length() <= 128), "Invalid option");
                var request = new ChoiceOptionRequest();
                request.setId(option.getId()); request.setText(option.getText()); request.setCorrect(option.isCorrect());
                return request;
            }).toList();
            normalized.add(new Question(question.id(), prompt, image, question.kind(), question.weight(), ChoiceGrading.normalizeOptions(question.kind(), options)));
        }
        require(config.minPassMarks() >= 1 && config.minPassMarks() <= questions.stream().mapToInt(Question::weight).sum(), "Invalid pass mark");
        return List.copyOf(normalized);
    }

    public static Grade grade(Definition definition, List<Answer> answers) {
        require(answers != null && answers.size() == definition.questions().size(), "Answer every question once");
        Map<UUID, Answer> byQuestion = new HashMap<>();
        for (Answer answer : answers) require(answer != null && byQuestion.put(answer.questionId(), answer) == null, "Repeated question");
        List<Graded> graded = new ArrayList<>();
        int total = 0, maximum = 0;
        for (Question question : definition.questions()) {
            var answer = byQuestion.get(question.id());
            require(answer != null, "Missing or unknown question");
            var selection = ChoiceGrading.normalizeSelection(question.kind(), question.options(), answer.selectedOptionIds()).stream().sorted().toList();
            int earned = ChoiceGrading.isCorrect(question.options(), selection) ? question.weight() : 0;
            graded.add(new Graded(question.id(), selection, earned)); total += earned; maximum += question.weight();
        }
        return new Grade(List.copyOf(graded), total, maximum, total >= definition.minPassMarks());
    }

    public enum Effect { AWARD, REVERSE, KEEP }
    public static Effect effect(boolean awarded, boolean rescued, boolean countedPass) {
        return awarded == (rescued || countedPass) ? Effect.KEEP : awarded ? Effect.REVERSE : Effect.AWARD;
    }
    private static boolean text(String value, int max) {
        return value != null && !value.isBlank() && value.length() <= max && !value.contains("{{");
    }
    static void require(boolean valid, String message) { if (!valid) throw new BadRequestException(message); }
}
