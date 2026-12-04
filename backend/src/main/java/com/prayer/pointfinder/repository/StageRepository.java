package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.Stage;
import com.prayer.pointfinder.entity.TransitionType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public interface StageRepository extends JpaRepository<Stage, UUID> {

    List<Stage> findByGameIdOrderByOrderIndexAsc(UUID gameId);

    int countByGameId(UUID gameId);

    boolean existsByIdAndGameId(UUID id, UUID gameId);

    boolean existsByTriggerBaseIdAndGameIdNot(UUID baseId, UUID gameId);

    void deleteByGameId(UUID gameId);

    @Modifying
    @Query("UPDATE Stage s SET s.isActive=false, s.quizOpenedRun=null WHERE s.game.id=:gameId AND s.quizOpenedRun IS NOT NULL")
    int resetQuizOpenedStages(@Param("gameId") UUID gameId);

    @Modifying
    @Query("UPDATE Stage s SET s.orderIndex = :orderIndex WHERE s.id = :id AND s.game.id = :gameId")
    int updateOrderIndex(@Param("id") UUID id, @Param("gameId") UUID gameId, @Param("orderIndex") int orderIndex);

    /**
     * Finds stages that are due for scheduled activation: transition type is 'scheduled',
     * not yet active, and scheduledAt is at or before the given cutoff time.
     */
    List<Stage> findByTransitionTypeAndIsActiveAndScheduledAtBefore(
            TransitionType transitionType, boolean isActive, OffsetDateTime before);

    /**
     * Activates a stage only if it is still inactive, still scheduled, and its
     * scheduled time is still due at update time. Returns 1 when this call
     * made the transition, 0 otherwise. Two overlapping job runs activate a
     * stage once, and an operator who rescheduled or switched the transition
     * type between the job's query and its update is not overwritten.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Stage s SET s.isActive = true WHERE s.id = :stageId AND s.isActive = false "
            + "AND s.transitionType = com.prayer.pointfinder.entity.TransitionType.scheduled "
            + "AND s.scheduledAt IS NOT NULL AND s.scheduledAt <= :now")
    int activateIfScheduledAndDue(@Param("stageId") UUID stageId, @Param("now") OffsetDateTime now);

    /** Trigger stages still waiting on this base. */
    List<Stage> findByGameIdAndTransitionTypeAndTriggerBaseIdAndIsActiveFalse(
            UUID gameId, TransitionType transitionType, UUID triggerBaseId);

    /**
     * Activates a trigger stage only if it is still inactive and still bound to
     * this base. Returns 1 when this call made the transition, 0 otherwise, so
     * two teams completing the trigger base at once open the stage once and an
     * operator who re-pointed the trigger meanwhile is not overwritten.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Stage s SET s.isActive = true WHERE s.id = :stageId AND s.isActive = false "
            + "AND s.transitionType = com.prayer.pointfinder.entity.TransitionType.trigger "
            + "AND s.triggerBaseId = :baseId")
    int activateIfTriggeredBy(@Param("stageId") UUID stageId, @Param("baseId") UUID baseId);
}
