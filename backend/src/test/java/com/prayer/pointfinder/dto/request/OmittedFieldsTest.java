package com.prayer.pointfinder.dto.request;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

/** The iOS and Android apps leave out the fields they do not know; that must not read as "clear it". */
class OmittedFieldsTest {

    private final ObjectMapper json = new ObjectMapper();

    @Test
    void aBaseUpdateTellsLeftOutFromCleared() throws Exception {
        var fromOlderApp = json.readValue("{\"name\":\"Gate\",\"lat\":1,\"lng\":2}", UpdateBaseRequest.class);
        assertFalse(fromOlderApp.isStageIdSent());
        assertFalse(fromOlderApp.isTagIdsSent());

        var cleared = json.readValue("{\"name\":\"Gate\",\"stageId\":null,\"tagIds\":null}", UpdateBaseRequest.class);
        assertTrue(cleared.isStageIdSent());
        assertNull(cleared.getStageId());
        assertTrue(cleared.isTagIdsSent());

        UUID stage = UUID.randomUUID();
        assertEquals(stage, json.readValue("{\"stageId\":\"" + stage + "\"}", UpdateBaseRequest.class).getStageId());
    }

    @Test
    void aChallengeUpdateTellsLeftOutFromCleared() throws Exception {
        var fromOlderApp = json.readValue("{\"title\":\"Count\"}", UpdateChallengeRequest.class);
        assertFalse(fromOlderApp.isTagIdsSent());
        assertFalse(fromOlderApp.isOperatorNotesSent());

        var cleared = json.readValue("{\"tagIds\":[],\"operatorNotes\":null}", UpdateChallengeRequest.class);
        assertTrue(cleared.isTagIdsSent());
        assertTrue(cleared.isOperatorNotesSent());
    }

    @Test
    void theBookkeepingIsNotPartOfTheRequest() throws Exception {
        assertFalse(json.writeValueAsString(new UpdateBaseRequest()).contains("Sent"));
        assertFalse(json.writeValueAsString(new UpdateChallengeRequest()).contains("Sent"));
    }
}
