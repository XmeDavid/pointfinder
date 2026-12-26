package com.prayer.pointfinder;

import com.prayer.pointfinder.config.ChunkedUploadProperties;
import com.prayer.pointfinder.config.HaProperties;
import com.prayer.pointfinder.oidc.OidcProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@EnableAsync
@EnableConfigurationProperties({ChunkedUploadProperties.class, HaProperties.class, OidcProperties.class})
public class PointFinderApplication {

    public static void main(String[] args) {
        SpringApplication.run(PointFinderApplication.class, args);
    }
}
