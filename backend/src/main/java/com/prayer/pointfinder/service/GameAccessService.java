package com.prayer.pointfinder.service;

import com.prayer.pointfinder.entity.Game;
import com.prayer.pointfinder.entity.OrgPermission;
import com.prayer.pointfinder.entity.Player;
import com.prayer.pointfinder.entity.User;
import com.prayer.pointfinder.entity.UserRole;
import com.prayer.pointfinder.exception.BadRequestException;
import com.prayer.pointfinder.exception.ConflictException;
import com.prayer.pointfinder.exception.ForbiddenException;
import com.prayer.pointfinder.exception.ResourceNotFoundException;
import com.prayer.pointfinder.repository.GameRepository;
import com.prayer.pointfinder.repository.OrgMembershipRepository;
import com.prayer.pointfinder.security.SecurityUtils;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class GameAccessService {

    private final GameRepository gameRepository;
    private final OrgMembershipRepository orgMembershipRepository;
    private final EntityManager entityManager;

    @Transactional(propagation = Propagation.MANDATORY)
    public Game getAccessibleGameForEdit(UUID gameId) {
        Game game = getAccessibleGame(gameId);
        var observedStatus = game.getStatus();
        entityManager.refresh(game, LockModeType.PESSIMISTIC_WRITE);
        if (game.getStatus() != observedStatus) {
            throw new ConflictException("Game status changed during this edit. Refresh before retrying.");
        }
        return game;
    }

    @Transactional(readOnly = true)
    public Game getAccessibleGame(UUID gameId) {
        Game game = gameRepository.findById(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Game", gameId));
        ensureCurrentUserCanAccessGame(game);
        return game;
    }

    @Transactional(readOnly = true)
    public void ensureCurrentUserCanAccessGame(UUID gameId) {
        Game game = gameRepository.findById(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Game", gameId));
        ensureCurrentUserCanAccessGame(game);
    }

    public void ensureCurrentUserCanAccessGame(Game game) {
        User currentUser = SecurityUtils.getCurrentUser();
        if (currentUser.getRole() == UserRole.admin) {
            return;
        }

        UUID currentUserId = currentUser.getId();
        if (game.getCreatedBy() != null && game.getCreatedBy().getId().equals(currentUserId)) {
            if (game.getOrganization() != null && gameRepository.isDepartedImplicitCreator(game.getId(), currentUserId)) {
                throw new ForbiddenException("You do not have access to this game");
            }
            return;
        }

        boolean isOperator = gameRepository.isUserOperator(game.getId(), currentUserId);
        if (isOperator) {
            return;
        }

        // Org games are visible to the org's members that may operate games.
        // OPERATE_GAMES is granted to every member by default, so this keeps
        // the previous "any member" behaviour while letting an owner revoke it.
        if (game.getOrganization() != null) {
            boolean canOperate = orgMembershipRepository
                    .findByOrganizationIdAndUserId(game.getOrganization().getId(), currentUserId)
                    .map(m -> m.hasPermission(OrgPermission.OPERATE_GAMES))
                    .orElse(false);
            if (canOperate) {
                return;
            }
        }

        throw new ForbiddenException("You do not have access to this game");
    }

    public void ensureCurrentUserIsAdmin() {
        User currentUser = SecurityUtils.getCurrentUser();
        if (currentUser.getRole() != UserRole.admin) {
            throw new ForbiddenException("Only administrators can perform this action");
        }
    }

    public boolean isCurrentCreator(Game game, UUID userId) {
        return game.getCreatedBy() != null && game.getCreatedBy().getId().equals(userId)
                && (game.getOrganization() == null || orgMembershipRepository.existsByOrganizationIdAndUserId(game.getOrganization().getId(), userId));
    }

    public void ensurePlayerBelongsToGame(Player player, UUID gameId) {
        UUID playerGameId = player.getTeam().getGame().getId();
        if (!playerGameId.equals(gameId)) {
            throw new ForbiddenException("Player does not belong to this game");
        }
    }

    /**
     * Generic guard: ensures the given entity's game ID matches the expected game ID.
     *
     * @param entityName   human-readable entity name for the error message (e.g. "Base", "Challenge")
     * @param entityGameId the game ID from the entity being checked
     * @param expectedGameId the game ID the entity should belong to
     * @throws BadRequestException if the IDs do not match
     */
    public void ensureBelongsToGame(String entityName, UUID entityGameId, UUID expectedGameId) {
        if (!entityGameId.equals(expectedGameId)) {
            throw new BadRequestException(entityName + " does not belong to this game");
        }
    }
}
