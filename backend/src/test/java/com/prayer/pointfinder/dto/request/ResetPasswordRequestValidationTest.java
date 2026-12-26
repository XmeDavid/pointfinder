package com.prayer.pointfinder.dto.request;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class ResetPasswordRequestValidationTest {
    private final Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

    @Test
    void asksForTheSameEightCharactersAsRegistration() {
        assertThat(validator.validate(withPassword("Seven77")))
            .anyMatch(v -> v.getPropertyPath().toString().equals("password"));
        assertThat(validator.validate(withPassword("Eight888"))).isEmpty();
    }

    private static ResetPasswordRequest withPassword(String password) {
        var req = new ResetPasswordRequest();
        req.setToken("token");
        req.setPassword(password);
        return req;
    }
}
