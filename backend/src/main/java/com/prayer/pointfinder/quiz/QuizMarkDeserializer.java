package com.prayer.pointfinder.quiz;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import java.io.IOException;

public class QuizMarkDeserializer extends JsonDeserializer<Integer> {
    @Override
    public Integer deserialize(JsonParser parser, DeserializationContext context) throws IOException {
        if (!parser.currentToken().isNumeric()) return context.reportInputMismatch(Integer.class,"Expected a numeric quiz mark");
        try {
            return parser.getDecimalValue().intValueExact();
        } catch (ArithmeticException invalid) {
            return context.reportInputMismatch(Integer.class,"Expected a whole-number quiz mark");
        }
    }
}
