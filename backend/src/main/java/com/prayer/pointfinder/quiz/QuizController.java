package com.prayer.pointfinder.quiz;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;
import static com.prayer.pointfinder.quiz.QuizTypes.*;

@RestController @RequiredArgsConstructor
public class QuizController {
    private static final String BASE = "/api/games/{gameId}/bases/{baseId}/quiz";
    private static final String TEAM = "/api/games/{gameId}/teams/{teamId}/bases/{baseId}/quiz";
    private static final String PLAYER = "/api/player/games/{gameId}/bases/{baseId}/quiz";
    private final QuizCatalog catalog;
    private final QuizPlay play;
    private final QuizResults results;

    @GetMapping("/api/games/{gameId}/quizzes/capabilities")
    public Capabilities capabilities(@PathVariable UUID gameId) {
        return new Capabilities(catalog.authoringEnabled(gameId));
    }
    public record Capabilities(boolean authoringEnabled) {}

    @GetMapping(BASE)
    public ResponseEntity<OperatorDefinition> definition(@PathVariable UUID gameId,@PathVariable UUID baseId) {
        var quiz = catalog.operatorRead(gameId,baseId);
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore()).eTag(QuizCatalog.etag(quiz.definition())).body(quiz);
    }
    @PutMapping(BASE)
    public ResponseEntity<Definition> save(@PathVariable UUID gameId,@PathVariable UUID baseId,@RequestBody @Valid Config body,
            @RequestHeader(value="If-Match",required=false) String match,@RequestHeader(value="If-None-Match",required=false) String noneMatch) {
        var write = catalog.save(gameId,baseId,body,match,noneMatch);
        return ResponseEntity.status(write.replay()?200:201).eTag(QuizCatalog.etag(write.value())).body(write.value());
    }
    @DeleteMapping(BASE)
    public ResponseEntity<Void> detach(@PathVariable UUID gameId,@PathVariable UUID baseId,@RequestHeader(value="If-Match",required=false) String match) {
        catalog.detach(gameId,baseId,match);
        return ResponseEntity.noContent().build();
    }
    @ExceptionHandler(QuizCatalog.Precondition.class)
    public ResponseEntity<Void> staleDefinition() { return ResponseEntity.status(412).build(); }
    @GetMapping(PLAYER)
    public PlayerView player(@PathVariable UUID gameId,@PathVariable UUID baseId) { return play.read(gameId,baseId); }
    @PostMapping(PLAYER+"/attempts")
    public ResponseEntity<Receipt> finish(@PathVariable UUID gameId,@PathVariable UUID baseId,@RequestBody @Valid Finalize body) {
        return response(play.finish(gameId,baseId,body));
    }
    @GetMapping(BASE+"/teams")
    public Page<Status> teams(@PathVariable UUID gameId,@PathVariable UUID baseId,@RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="50") int limit) {
        return results.teams(gameId,baseId,cursor,limit);
    }
    @GetMapping(TEAM+"/attempts")
    public Detail detail(@PathVariable UUID gameId,@PathVariable UUID teamId,@PathVariable UUID baseId,@RequestParam(required=false) UUID cursor,@RequestParam(defaultValue="50") int limit) {
        return results.detail(gameId,teamId,baseId,cursor,limit);
    }
    @PostMapping(TEAM+"/retry-grants")
    public ResponseEntity<ActionReceipt> grant(@PathVariable UUID gameId,@PathVariable UUID teamId,@PathVariable UUID baseId,@RequestBody @Valid Action body) {
        return response(play.act(gameId,teamId,baseId,"retry",null,body));
    }
    @PostMapping(TEAM+"/attempts/{attemptId}/{decision:pass|fail|swap}")
    public ResponseEntity<ActionReceipt> decide(@PathVariable UUID gameId,@PathVariable UUID teamId,@PathVariable UUID baseId,@PathVariable UUID attemptId,
            @PathVariable String decision,@RequestBody @Valid Action body) { return response(play.act(gameId,teamId,baseId,decision,attemptId,body)); }
    private static <T> ResponseEntity<T> response(Write<T> write) { return ResponseEntity.status(write.replay()?200:201).body(write.value()); }
}
