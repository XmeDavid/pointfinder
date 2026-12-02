package com.prayer.pointfinder.service;

import com.prayer.pointfinder.dto.request.CreateAssignmentRequest;
import com.prayer.pointfinder.dto.response.AssignmentResponse;
import com.prayer.pointfinder.entity.*;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ConflictException;
import com.prayer.pointfinder.exception.ErrorCode;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.*;
import com.prayer.pointfinder.websocket.GameEventBroadcaster;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class AssignmentService {

    private final AssignmentRepository assignmentRepository;
    private final BaseRepository baseRepository;
    private final ChallengeRepository challengeRepository;
    private final TeamRepository teamRepository;
    private final GameAccessService gameAccessService;
    private final GameEventBroadcaster eventBroadcaster;
    private final com.prayer.pointfinder.quiz.QuizCatalog quizCatalog;

    @Transactional(readOnly = true)
    public List<AssignmentResponse> getAssignmentsByGame(UUID gameId) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        return assignmentRepository.findByGameId(gameId).stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional(timeout = 10)
    public AssignmentResponse createAssignment(UUID gameId, CreateAssignmentRequest request) {
        Game game = resolveGame(gameId);
        quizCatalog.guardPair(gameId,request.getBaseId(),request.getChallengeId(),true);
        Base base = resolveBaseForGame(gameId, request.getBaseId());
        Challenge challenge = resolveChallengeForGame(gameId, request.getChallengeId());
        Team team = resolveTeamForGame(gameId, request.getTeamId());

        validateNoConflictingAssignment(gameId, base.getId(), team != null ? team.getId() : null);
        validateChallengeNotAlreadyAssignedToTeam(gameId, challenge.getId(), team != null ? team.getId() : null);

        Assignment assignment = Assignment.builder()
                .game(game)
                .base(base)
                .challenge(challenge)
                .team(team)
                .build();

        assignment = assignmentRepository.save(assignment);
        eventBroadcaster.broadcastGameConfig(gameId, "assignments", "created");
        return toResponse(assignment);
    }

    @Transactional(timeout = 10)
    public List<AssignmentResponse> bulkSetAssignments(UUID gameId, List<CreateAssignmentRequest> requests) {
        List<CreateAssignmentRequest> safeRequests = requests != null ? requests : List.of();

        Game game = resolveGame(gameId);
        validateBulkRequestConflicts(safeRequests);

        List<Assignment> assignmentsToSave = safeRequests.stream().map(req -> {
            quizCatalog.guardPair(gameId,req.getBaseId(),req.getChallengeId(),true);
            Base base = resolveBaseForGame(gameId, req.getBaseId());
            Challenge challenge = resolveChallengeForGame(gameId, req.getChallengeId());
            Team team = resolveTeamForGame(gameId, req.getTeamId());

            return Assignment.builder()
                    .game(game)
                    .base(base)
                    .challenge(challenge)
                    .team(team)
                    .build();
        }).toList();

        // Flush the delete before the inserts: Hibernate orders inserts ahead
        // of queued deletes, so rewriting a row that already exists would hit
        // uq_assignments_game_base_team and fail the whole grid write.
        assignmentRepository.deleteByGameId(gameId);
        assignmentRepository.flush();

        List<AssignmentResponse> result = assignmentsToSave.stream()
                .map(assignmentRepository::save)
                .map(this::toResponse)
                .toList();
        eventBroadcaster.broadcastGameConfig(gameId, "assignments", "updated");
        return result;
    }

    @Transactional(timeout = 10)
    public void deleteAssignment(UUID gameId, UUID assignmentId) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        Assignment assignment = assignmentRepository.findByIdAndGameId(assignmentId, gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Assignment", assignmentId));
        assignmentRepository.delete(assignment);
        eventBroadcaster.broadcastGameConfig(gameId, "assignments", "deleted");
    }

    private Game resolveGame(UUID gameId) {
        quizCatalog.lock(gameId);
        return gameAccessService.getAccessibleGame(gameId);
    }

    private Base resolveBaseForGame(UUID gameId, UUID baseId) {
        Base base = baseRepository.findById(baseId)
                .orElseThrow(() -> new ResourceNotFoundException("Base", baseId));
        ensureBelongsToGame("Base", base.getGame().getId(), gameId);
        return base;
    }

    private Challenge resolveChallengeForGame(UUID gameId, UUID challengeId) {
        Challenge challenge = challengeRepository.findById(challengeId)
                .orElseThrow(() -> new ResourceNotFoundException("Challenge", challengeId));
        ensureBelongsToGame("Challenge", challenge.getGame().getId(), gameId);
        return challenge;
    }

    private Team resolveTeamForGame(UUID gameId, UUID teamId) {
        if (teamId == null) {
            return null;
        }

        Team team = teamRepository.findById(teamId)
                .orElseThrow(() -> new ResourceNotFoundException("Team", teamId));
        ensureBelongsToGame("Team", team.getGame().getId(), gameId);
        return team;
    }

    private void ensureBelongsToGame(String entityName, UUID entityGameId, UUID expectedGameId) {
        gameAccessService.ensureBelongsToGame(entityName, entityGameId, expectedGameId);
    }

    private void validateNoConflictingAssignment(UUID gameId, UUID baseId, UUID teamId) {
        if (teamId != null) {
            if (assignmentRepository.existsByGameIdAndBaseIdAndTeamId(gameId, baseId, teamId)) {
                throw new ConflictException("Team already has an assignment for this base", ErrorCode.ASSIGNMENT_TEAM_HAS_BASE);
            }
            if (assignmentRepository.existsByGameIdAndBaseIdAndTeamIdIsNull(gameId, baseId)) {
                throw new ConflictException("Base already has an 'All Teams' assignment", ErrorCode.ASSIGNMENT_BASE_ALL_TEAMS);
            }
            return;
        }

        if (assignmentRepository.existsByGameIdAndBaseIdAndTeamIdIsNull(gameId, baseId)) {
            throw new ConflictException("Base already has an 'All Teams' assignment", ErrorCode.ASSIGNMENT_BASE_ALL_TEAMS);
        }
        if (assignmentRepository.existsByGameIdAndBaseIdAndTeamIdIsNotNull(gameId, baseId)) {
            throw new ConflictException("Base already has team-specific assignments", ErrorCode.ASSIGNMENT_BASE_TEAM_SPECIFIC);
        }
    }

    /**
     * A team meets a challenge at exactly one base. An "All Teams" row counts
     * for every team, so a challenge cannot be all-teams at one base and
     * team-specific at another, in either order.
     */
    private void validateChallengeNotAlreadyAssignedToTeam(UUID gameId, UUID challengeId, UUID teamId) {
        if (teamId != null) {
            if (assignmentRepository.existsByGameIdAndChallengeIdAndTeamId(gameId, challengeId, teamId)) {
                throw new ConflictException("This challenge is already assigned to this team at another base", ErrorCode.ASSIGNMENT_CHALLENGE_TEAM_ELSEWHERE);
            }
            if (assignmentRepository.existsByGameIdAndChallengeIdAndTeamIdIsNull(gameId, challengeId)) {
                throw new ConflictException("This challenge already waits for every team at another base", ErrorCode.ASSIGNMENT_CHALLENGE_REPEATED);
            }
        } else {
            if (assignmentRepository.existsByGameIdAndChallengeIdAndTeamIdIsNull(gameId, challengeId)) {
                throw new ConflictException("This challenge is already assigned as an 'All Teams' assignment at another base", ErrorCode.ASSIGNMENT_CHALLENGE_ALL_TEAMS_ELSEWHERE);
            }
            if (assignmentRepository.existsByGameIdAndChallengeIdAndTeamIdIsNotNull(gameId, challengeId)) {
                throw new ConflictException("This challenge is already assigned to a team at another base", ErrorCode.ASSIGNMENT_CHALLENGE_REPEATED);
            }
        }
    }

    private void validateBulkRequestConflicts(List<CreateAssignmentRequest> requests) {
        Set<String> seenTeamSpecific = new HashSet<>();
        Set<UUID> basesWithAllTeams = new HashSet<>();
        Set<UUID> basesWithTeamSpecific = new HashSet<>();
        Set<String> seenChallengeTeam = new HashSet<>();
        Set<UUID> seenChallengeAllTeams = new HashSet<>();

        for (CreateAssignmentRequest req : requests) {
            UUID baseId = req.getBaseId();
            UUID teamId = req.getTeamId();
            UUID challengeId = req.getChallengeId();

            if (teamId == null) {
                if (basesWithTeamSpecific.contains(baseId)) {
                    throw new ConflictException("Cannot mix 'All Teams' and team-specific assignments for the same base", ErrorCode.ASSIGNMENT_MIXED_MODES);
                }
                if (!basesWithAllTeams.add(baseId)) {
                    throw new ConflictException("Duplicate 'All Teams' assignment for the same base", ErrorCode.ASSIGNMENT_DUPLICATE);
                }
                if (!seenChallengeAllTeams.add(challengeId)) {
                    throw new ConflictException("Same challenge assigned as 'All Teams' at multiple bases", ErrorCode.ASSIGNMENT_CHALLENGE_REPEATED);
                }
                continue;
            }

            if (basesWithAllTeams.contains(baseId)) {
                throw new ConflictException("Cannot mix team-specific and 'All Teams' assignments for the same base", ErrorCode.ASSIGNMENT_MIXED_MODES);
            }

            String key = baseId + ":" + teamId;
            if (!seenTeamSpecific.add(key)) {
                throw new ConflictException("Duplicate assignment for the same base and team", ErrorCode.ASSIGNMENT_DUPLICATE);
            }
            basesWithTeamSpecific.add(baseId);

            String challengeTeamKey = challengeId + ":" + teamId;
            if (!seenChallengeTeam.add(challengeTeamKey)) {
                throw new ConflictException("Same challenge assigned to the same team at multiple bases", ErrorCode.ASSIGNMENT_CHALLENGE_REPEATED);
            }
        }

        // Across columns: an all-teams row at base X means every team meets the
        // challenge there, so a team-specific row for it at another base repeats it.
        java.util.Map<UUID, UUID> allTeamsBaseByChallenge = new java.util.HashMap<>();
        for (CreateAssignmentRequest req : requests) {
            if (req.getTeamId() == null) allTeamsBaseByChallenge.put(req.getChallengeId(), req.getBaseId());
        }
        for (CreateAssignmentRequest req : requests) {
            if (req.getTeamId() == null) continue;
            UUID allTeamsBase = allTeamsBaseByChallenge.get(req.getChallengeId());
            if (allTeamsBase != null && !allTeamsBase.equals(req.getBaseId())) {
                throw new ConflictException("Same challenge assigned for all teams at one base and to a team at another", ErrorCode.ASSIGNMENT_CHALLENGE_REPEATED);
            }
        }
    }

    private AssignmentResponse toResponse(Assignment a) {
        return AssignmentResponse.builder()
                .id(a.getId())
                .gameId(a.getGame().getId())
                .baseId(a.getBase().getId())
                .challengeId(a.getChallenge().getId())
                .teamId(a.getTeam() != null ? a.getTeam().getId() : null)
                .build();
    }
}
