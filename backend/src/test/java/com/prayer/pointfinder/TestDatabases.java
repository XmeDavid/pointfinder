package com.prayer.pointfinder;

import org.flywaydb.core.Flyway;
import org.testcontainers.containers.PostgreSQLContainer;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Hands each integration test class an isolated, fully migrated database.
 *
 * <p>One PostgreSQL container serves the whole test JVM. The migrations run once, into a template,
 * and every class gets a copy of it. Starting a container and replaying every migration per class
 * was most of the suite's running time. Testcontainers removes the container when the JVM exits.
 */
final class TestDatabases {

    private static final String TEMPLATE = "pointfinder_template";
    private static final AtomicInteger COUNTER = new AtomicInteger();

    private TestDatabases() {
    }

    /** Started on first use, so a run without Docker can still skip these tests. */
    private static final class Holder {
        static final PostgreSQLContainer<?> POSTGRES = start();

        private static PostgreSQLContainer<?> start() {
            PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
                    .withDatabaseName(TEMPLATE)
                    .withUsername("test")
                    .withPassword("test")
                    // The default minute is not enough when the machine is busy, and every class depends on this one start.
                    .withStartupTimeout(Duration.ofMinutes(3));
            postgres.start();
            Flyway.configure()
                    .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                    .locations("classpath:db/migration")
                    .load()
                    .migrate();
            return postgres;
        }
    }

    /** Creates a new migrated database and returns the URL the application should connect to. */
    static String create() {
        String name = "pointfinder_test_" + COUNTER.incrementAndGet();
        // PostgreSQL copies a template only while nobody is connected to it.
        try (Connection connection = DriverManager.getConnection(url("postgres"), username(), password());
             Statement statement = connection.createStatement()) {
            statement.execute("CREATE DATABASE " + name + " TEMPLATE " + TEMPLATE);
        } catch (SQLException e) {
            throw new IllegalStateException("Could not create test database " + name, e);
        }
        return url(name) + "?stringtype=unspecified";
    }

    static String username() {
        return Holder.POSTGRES.getUsername();
    }

    static String password() {
        return Holder.POSTGRES.getPassword();
    }

    private static String url(String database) {
        PostgreSQLContainer<?> postgres = Holder.POSTGRES;
        return "jdbc:postgresql://" + postgres.getHost() + ":"
                + postgres.getMappedPort(PostgreSQLContainer.POSTGRESQL_PORT) + "/" + database;
    }
}
