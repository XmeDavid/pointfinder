package com.prayer.pointfinder.repository;

import com.prayer.pointfinder.entity.TeamVariable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface TeamVariableRepository extends JpaRepository<TeamVariable, UUID> {

    List<TeamVariable> findByGameId(UUID gameId);

    List<TeamVariable> findByGameIdAndTeamId(UUID gameId, UUID teamId);

    void deleteByGameId(UUID gameId);

}
