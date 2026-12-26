"""Scenes for stage.py. Each function fills the stage and points the camera."""


def lineup(stage):
    """Everyone side by side."""
    stage.actor('guide', 'guide', at=(0, 0, 0), yaw=14)
    stage.camera(look=(0, 0, 5.35), tall=12.1)
