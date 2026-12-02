package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.SubmissionRepository;
import com.prayer.pointfinder.repository.TeamUploadRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

/**
 * Authorises a caller to read a file attached to a submission.
 */
@Service
@RequiredArgsConstructor
public class FileAccessService {

    private final GameAccessService gameAccessService;
    private final SubmissionRepository submissionRepository;
    private final TeamUploadRepository teamUploads;

    @Transactional(readOnly = true)
    public void ensureOperatorCanReadFile(UUID gameId, String filename) {
        gameAccessService.ensureCurrentUserCanAccessGame(gameId);
        List<String> candidates = fileUrlCandidates(gameId, filename);
        if (!submissionRepository.existsByGameIdAndFileUrlIn(gameId, candidates)) {
            throw new ResourceNotFoundException("File not found: " + filename);
        }
    }

    @Transactional(readOnly = true)
    public void ensurePlayerCanReadFile(UUID gameId, String filename, Player player) {
        gameAccessService.ensurePlayerBelongsToGame(player, gameId);
        List<String> candidates = fileUrlCandidates(gameId, filename);
        UUID teamId = player.getTeam().getId();
        if (!submissionRepository.existsByTeamIdAndFileUrlIn(teamId, candidates)
                || !teamUploads.ownsAll(gameId, teamId, List.of(canonicalUrl(gameId, filename)))) {
            throw new ResourceNotFoundException("File not found: " + filename);
        }
    }

    private List<String> fileUrlCandidates(UUID gameId, String filename) {
        return List.of(
                canonicalUrl(gameId, filename),
                "/api/player/files/" + gameId + "/" + filename,
                "/uploads/" + gameId + "/" + filename
        );
    }

    private String canonicalUrl(UUID gameId, String filename) {
        return "/api/games/" + gameId + "/files/" + filename;
    }
}
