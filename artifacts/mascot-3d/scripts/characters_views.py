"""Scenes that show the three friends. Use with stage.py as characters_views:NAME, or several with characters_shots.py."""

# What characters_shots.py renders for poses:WHO
CHECKS = [('guide', 0), ('wave', 0), ('walk', 0), ('walk', .25), ('walk', .5), ('bound', 0), ('relaxed', 0), ('thumbs_up', 0)]
VIEWS = {'front': 0, 'quarter': 38, 'back': 180}


def lineup(stage):
    """All three side by side."""
    stage.actor('rust', 'wave', .1, at=(-6.6, .5, 0), yaw=16)
    stage.actor('guide', 'guide', at=(0, 0, 0), yaw=14)
    stage.actor('slate', 'thumbs_up', at=(6.0, .3, 0), yaw=-10)
    stage.camera(look=(-.4, 0, 5.4), tall=12.4, aspect=1.8)


def walking(stage):
    """The three on the move, seen from their front left."""
    for i, (who, u) in enumerate((('rust', .5), ('guide', 0), ('slate', .56))):
        stage.actor(who, 'walk', u, at=((i - 1) * 4.7, 0, 0), yaw=32)
    stage.camera(look=(-.5, 0, 5.4), tall=12.4, aspect=1.5)


def from_behind(stage):
    """Packs and the backs of their heads."""
    for i, who in enumerate(('slate', 'guide', 'rust')):
        stage.actor(who, 'relaxed', at=((i - 1) * 5.4, 0, 0), yaw=(168, 180, 196)[i])
    stage.camera(look=(.4, 0, 5.4), tall=12.4, aspect=1.6)


def turn(who, pose='relaxed', u=0., look=5.35, tall=12.3, gap=7.4, yaws=(0, 40, 90, 180)):
    """One character from several sides in one picture."""
    def scene(stage):
        for i, yaw in enumerate(yaws):
            stage.actor(who, pose, u, at=((i - (len(yaws) - 1) / 2) * gap, 0, 0), yaw=yaw)
        stage.camera(look=(0, 0, look), tall=tall, aspect=gap * len(yaws) / tall)
    return scene


def close(who, pose, look, tall, yaw=0., u=0.):
    def scene(stage):
        stage.actor(who, pose, u, yaw=yaw)
        stage.camera(look=look, tall=tall)
    return scene


rust_turn, slate_turn = turn('rust'), turn('slate')
rust_hair, slate_hair = (turn(w, look=8.9, tall=5.4, gap=5.6) for w in ('rust', 'slate'))
rust_low, slate_low = (turn(w, look=2.6, tall=5.6, gap=5.2) for w in ('rust', 'slate'))
rust_full = close('rust', 'guide', (.6, 0, 5.5), 12.3, 14)
slate_full = close('slate', 'wave', (.2, 0, 5.5), 12.3, 14)
rust_portrait = close('rust', 'wave', (-.4, 0, 8.3), 7.6, 24)
rust_tail = close('rust', 'relaxed', (1.2, 0, 8.6), 6.8, 215)
rust_chest = close('rust', 'guide', (.2, 0, 5.2), 4.8, 18)
rust_pack = close('rust', 'relaxed', (0, 0, 5.2), 4.6, 150)
slate_portrait = close('slate', 'thumbs_up', (0, 0, 8.2), 6.6, 24)
slate_nape = close('slate', 'relaxed', (0, 0, 8.4), 6.0, 215)
slate_chest = close('slate', 'guide', (0, 0, 5.2), 4.8, 24)
slate_pack = close('slate', 'relaxed', (0, 0, 5.2), 4.8, 210)
