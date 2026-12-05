package com.prayer.pointfinder.util;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class LogReferenceTest {
    @Test
    void referencesCorrelateOnlyWithinTheirNamespace() {
        String address = "scout@example.test";
        String reference = LogReference.email(address);
        assertThat(reference).matches("[0-9a-f]{24}").isEqualTo(LogReference.email(" Scout@Example.Test "));
        assertThat(LogReference.device(address)).matches("[0-9a-f]{24}")
                .isNotEqualTo(reference).isNotEqualTo(LogReference.device("some-other-device"));
        assertThat(LogReference.device(null)).isEqualTo("none");
    }
}
