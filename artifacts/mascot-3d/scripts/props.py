"""Every object the characters use. Each function takes the stage and options and returns a kit.prop handle.

    import props
    me = props.phone(stage, screen='screen_challenge.png')
    kit.put(props.post(stage, tap=True), (2, -1, 0), (0, 0, 20))
"""
from props_devices import phone, tablet, laptop
from props_bases import post, hanging_tag, plaque, pin, STATES
from props_paper import paper_map, join_card, challenge_card
from props_gear import flag, flutter, bottle, lantern, binoculars, notebook, backpack, TEAMS
from props_holds import HOLDS, attach, both, hold, reach, spot, upright
from props_paint import pulse
