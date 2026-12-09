"""From a student's words to a scene on the board.

The AI reads the description and answers with a Sketch (see `app.sketch`): what rests on what, what is tied to what,
which way each slope rises. AnySics lays the sketch out itself. When the sketch can't be drawn as it is (a rope with no
pulley between two surfaces, a block listed on two surfaces), the AI gets one more turn with the problems named;
whatever is still wrong after that is left out of the drawing, and the student is told what.

A situation drawn on the board goes to the AI as an image, with its pen strokes; the AI also says where on the image each
surface, block and pulley is drawn, and the laid-out scene is moved there (see `app.drawn`), so the board shows the
situation where the student drew it.
"""

import base64
import json
import logging
from dataclasses import dataclass, field

from pydantic import ValidationError

from app import llm
from app.drawn import Frame, place_as_drawn
from app.schemas import Scene, validate_scene
from app.sketch import Drawing, DrawnSketch, Note, Sketch, lay_out, read_back
from app.solver import solve
from app.solver.extras import has_extras as moves_on_its_own
from app.strokes import outline

logger = logging.getLogger(__name__)

# Laying a situation out takes some thought (which end is the top, which block is first), but the student is waiting.
DESCRIBE_EFFORT = "medium"
DESCRIBE_MAX_TOKENS = 16000
MAX_TEXT = 2000
# A drawing arrives as a PNG of black lines on white, at most 1568 pixels on its long side: well under a megabyte.
MAX_IMAGE_CHARS = 4_000_000

DESCRIBE_SYSTEM = (
    "You turn a high school student's description of a mechanics situation into a sketch that AnySics, a 2D diagram "
    "tool, draws on its board. Answer with one JSON object that fits the JSON schema at the end, and nothing else: no "
    "words before or after it and no code fence. AnySics works out every position itself: you only say what rests on "
    "what, what is tied to what and which way things lean.\n\n"
    "The user message holds text (the description), currentSketch (the scene on the board now, in the same format, or "
    "null when the board is empty) and sometimes problems and previousSketch (see below).\n\n"
    "What AnySics draws:\n"
    "- blocks: at most four, labelled A, B, C and D in the order the text introduces them (m1 or the first block is A). "
    "massKg is the mass. A block rests on a surface (on: the surface id; onBlock null), sits on top of another block "
    "(onBlock: that block's label; on null; muS and muK are then the friction between the two blocks), or is in the air "
    "(on and onBlock null): hanging from a rope over a pulley, from a rope tied to the ceiling or a stand or from a spring "
    "on the ceiling, or falling freely. A body dropped or thrown over a surface it falls or lands on has above (that "
    "surface's id) and heightM (how high its bottom starts above it, 5 when the text gives none). "
    "muS and muK are null unless the block sits on another block. shape is block for a box, crate, book or cart; ball "
    "for a solid ball or sphere; cylinder for a solid cylinder, disc, wheel or can; ring for a thin ring or hoop; car for "
    "a car, truck or toy car. A "
    "ball, cylinder or ring is as wide as a block and rolls on its surface (a rope or push on it acts at its centre, like "
    "an axle); it never sits on a block, carries one or hangs from a spring. A hollow ball is drawn as a ball, with a "
    "simplified note. A car runs on wheels that turn freely, so its surface gives it no friction along it; it never sits "
    "on a block, carries one or hangs from a spring, though a spring to a post along its surface may hold it. A ball, "
    "cylinder or ring that the text says rolls needs friction to "
    "roll: when the text gives none, give its surface muS and muK 0.4 with an assumed note.\n"
    "- A body already moving when the situation starts (rolling, sliding, driving, thrown or launched) has speedMps, its "
    "speed in m/s, and headingDeg, the way it moves in degrees counter-clockwise from the right (0 right, 90 up, 180 "
    "left, 270 down); on a surface only the way along it counts. Only a body that no rope or tether holds, that hangs "
    "from no spring, that sits on no block and carries none, can start moving (a spring to a post along its surface may "
    "hold it); every other body starts at rest. A car that must jump a gap "
    "needs speed: 12 to 20 m/s when the text gives none.\n"
    "- surfaces: s1, s2, s3 from left to right. angleDeg is how steep it is (0 for a table, floor or ground; at most "
    "75 for an incline; 90 for an upright wall). risesTo is the side of its high end; draw an incline rising to the "
    "right unless the text says otherwise. "
    "muS and muK are the static and kinetic friction coefficients with the blocks on it. blocks lists the labels of the "
    "blocks resting on it from its left end to its right end. joinsPrevious true makes it start where the previous "
    "surface ends: the two slopes of a double incline meeting at the top, a table whose edge leads down a slope, or the "
    "floor at the foot of a ramp, which a body rolling down the ramp runs onto.\n"
    "- A seesaw or lever is a plank on a fulcrum that tips: seesaw true, angleDeg its tilt as it is let go (0 when it "
    "starts level or the text gives no tilt) with risesTo its high end, at most until its low end rests on its ground "
    "(about 15 degrees for a 10 m plank pivoted in its middle), pivotAt where its "
    "fulcrum is along it (0.5 for the middle), massKg the plank's own mass (0 when it is light or not given), blocks its "
    "blocks from left to right; AnySics draws them at its ends. It stands on its own: joinsPrevious and afterGap false.\n"
    "- medium is the fluid the whole situation is in: vacuum unless the text says otherwise; air when the text asks for "
    "air resistance, drag or buoyancy in air; water, oil or honey (syrup too) when the bodies are in that liquid. AnySics "
    "then buoys every body up with the weight of the fluid it takes the room of and drags on what moves through it, so "
    "a heavy body falls faster than a light one of the same size. A body's volumeL is its volume in litres when the text "
    "gives it or its size (a ball 10 cm across is 0.52 L, a 10 cm cube 1 L), else null for AnySics's 0.5 L.\n"
    "- A platform reached by a jump across an empty gap from the end of the previous surface (the ramp a car, ball or "
    "block leaves) has afterGap true and joinsPrevious false, gapM the gap's width in m (null to let AnySics choose one "
    "the jump clears) and heightM how much higher the platform starts than the ramp ends (0 for the same height, "
    "negative when lower).\n"
    "- A wall (angleDeg 90) is a vertical surface that blocks are pressed against: risesTo right when the wall stands "
    "to the right of its blocks, left when it stands to their left (to the right unless the text says otherwise), and "
    "blocks lists its blocks from the bottom up. Only a push toward the wall presses a block against it, so a block "
    "with no such push slides down the wall without friction. A block pressed against a block that is pressed against "
    "the wall sits on it (onBlock), on the side away from the wall.\n"
    "- pulleys: at most three, frictionless. One mounted at an end of a surface has surface (its id) and "
    "end: left, right, top or bottom (top and bottom are the high and low ends of an incline or a wall). A pulley whose two "
    "blocks both hang from it hangs from the ceiling: surface and end null. massKg is 0 for a massless pulley (also "
    "called light or ideal), or the pulley's mass when the text gives one: AnySics draws such a pulley as a uniform "
    "disc that the rope turns, so the rope pulls its two sides differently. A pulley called a disc, a wheel or a "
    "cylinder is still a pulley, not a block.\n"
    "- ropes: at most three, massless and never stretching. blocks names the two blocks it joins; pulley is the pulley "
    "it runs over, or null for a rope tied straight between two blocks on the same surface. Each pulley carries one "
    "rope. A block on a surface holds at most two ropes, one on each side; a hanging block hangs from one rope; a block "
    "on top of another block holds no rope. A block on a table or incline joined to a hanging block goes over a pulley "
    "at the end of that surface on the hanging block's side; two blocks on two surfaces that meet go over a pulley "
    "where they meet. On a surface, list a block tied over a pulley last on the pulley's side.\n"
    "- tethers: ropes tied from a block to something fixed, ids t1, t2. A block on a surface tied by a rope, string or "
    "cord to a post, peg, nail or wall at an end of that surface has anchor left, right, top or bottom (that end); a "
    "block held still on an incline by a rope tied at the top is tied at the top. A block in the air hanging from a rope "
    "tied to the ceiling has anchor ceiling, and one hanging from a rope tied to the arm of a stand, post or frame on the "
    "ground beside it has anchor stand. A block has at most one tether, and it counts as one of the block's ropes, "
    "so a hanging block tied to the ceiling hangs from nothing else. Each end of a surface takes one tether, from the "
    "block nearest it (list that block first or last on that side), and no pulley sits at that end. A rope between two "
    "blocks is a rope, not a tether. A pendulum is a hanging block or ball (its bob) tied to the ceiling or a stand: "
    "swingDeg is how far from straight down its rope is pulled before it is let go, positive with the bob out to the "
    "right (30 when the text gives no angle, 0 for a block that hangs still), and lengthM the rope's length from the hook "
    "to the bob's middle in m (null when not given).\n"
    "- pieces: at most three rows of dominoes standing on end (kind dominoes, ids d1, d2, count up to 12) or walls of "
    "bricks (kind bricks, ids w1, w2, count bricks in each course up to 6, rows courses up to 8), standing on a surface "
    "that is not a wall or a seesaw and no steeper than 30 degrees. massKg is each piece's mass (null when not given), "
    "and at is where on its surface they stand: left, middle or right, in the path of the body that hits them. A body "
    "that moves into them knocks them over. They are not blocks: they take no label and no rope, push or spring.\n"
    "- touching: pairs of blocks side by side on one surface, next to each other in its list, that press on each other "
    "(a push on one moves both).\n"
    "- pushes: at most one per block, ids f1, f2. magnitudeN in N, and angleDeg its direction in degrees "
    "counter-clockwise from the right: 0 is right, 90 up, 180 left, 270 down. On an incline of angle a rising to the "
    "right, up the slope is a and down the slope is 180 plus a; on one rising to the left, up the slope is 180 minus a "
    "and down the slope is 360 minus a. A push that presses a block against a wall points at the wall: 0 for a wall on "
    "the block's right, 180 for one on its left, or tilted up or down from that. A push on a block in the air is "
    "straight up or down.\n"
    "- springs: at most one, id k1, only with a single block and no rope or tether. A block or car on a surface tied to a post at an end "
    "of that surface (anchor left, right, top or bottom), or a block in the air hanging from a hook on the ceiling "
    "(anchor ceiling). kNPerM is the stiffness (for a car's spring the text gives none for, 2 N/m for each kg of the car, "
    "at most 2000, with an assumed note), restM the natural length in m (null when the text does not give it), "
    "stretchM how much longer than natural the spring is at the start, in m: positive stretched, negative compressed, "
    "0 at its natural length. A block hanging at rest from a spring is stretched by m g / k; one released from the "
    "unstretched spring has stretchM 0.\n"
    "- g in m/s^2: 9.8 unless the text gives another value.\n\n"
    "Analyze plays the motion out. Bodies that start at rest, tied by ropes and pulleys or pushed, move with one "
    "acceleration and stop at the first obstacle. A scene with a body that already moves, a pendulum, a seesaw, a car or "
    "dominoes and bricks plays out in full instead: bodies run from one surface onto the next, fly off the end of a ramp "
    "and land, fall onto the ground, swing, tip and knock things over. AnySics cannot draw pulleys with friction, more "
    "than four blocks, three blocks stacked, a rope on a block that sits on another block, a rope wound around a "
    "cylinder (a yo-yo), a spring with two blocks or with a rope, a spring between two blocks, a speed on a body that a "
    "rope holds, that hangs from a spring or that is stacked, loops or curved tracks, a fluid other than air, water, oil "
    "or honey (draw the nearest of those), a fluid that fills only part of the scene, or a surface that moves other than "
    "a seesaw. Leave such things out and say so in a note, and keep the rest of the situation. When nothing of the text can be drawn (it is not a situation with blocks and "
    "forces), set drawable false and say why in reason, one short sentence for the student; otherwise drawable true and "
    "reason null.\n\n"
    "Values the text does not give: choose a sensible one (a block of 2 kg, an incline of 30 degrees) and say so in a "
    "note. A surface the text calls smooth or frictionless, or whose friction it never mentions, has muS 0 and muK 0. "
    "A single friction coefficient that is not called static or kinetic is used for both; when the text gives only "
    "one of them, use it for both. muK is never larger than muS.\n\n"
    "notes: one per thing the student should check, kind assumed (a value or arrangement you chose because the text "
    "does not say), left out (something in the text AnySics cannot draw) or simplified (drawn simpler than the text "
    "says). about is the label or id of the element it is about (A, s1, p1, r1, f1, k1, t1, d1) or null. Each text is one short "
    "sentence of at most twelve words that a high school student follows, with no dashes, such as \"No mass is given, "
    "so B is 2 kg.\" or \"The pulley's friction is ignored.\" When the text calls the blocks something else (m1, the cart), "
    "add an assumed note such as \"The cart is block A.\" Write no note for what the text states plainly. A question "
    "the text asks (find the tension) needs no note.\n\n"
    "startsFrom: when the text asks for a change to the scene on the board (make the slope steeper, add friction, hang "
    "a 3 kg block from it, now push A with 10 N), start from currentSketch, change only what the text asks, keep "
    "everything else exactly as it is (same labels, ids, values and order), and set startsFrom current. When the text "
    "describes a situation of its own, ignore the board and set startsFrom nothing.\n\n"
    "When the message holds problems, your previous answer to this text could not be used for those reasons, and "
    "previousSketch, when it is there, is that answer: answer again with a corrected sketch of the same situation.\n\n"
    "Example. Text: \"A 4 kg block sits on a smooth 30 degree incline. A string tied to it runs up the slope over a "
    "pulley at the top and holds a 2 kg mass hanging straight down.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":30,'
    '"risesTo":"right","muS":0,"muK":0,"blocks":["A"],"joinsPrevious":false}],"blocks":[{"label":"A","massKg":4,'
    '"on":"s1","onBlock":null,"muS":null,"muK":null,"shape":"block"},{"label":"B","massKg":2,"on":null,"onBlock":null,"muS":null,'
    '"muK":null,"shape":"block"}],"pulleys":[{"id":"p1","surface":"s1","end":"top","massKg":0}],"ropes":[{"id":"r1","blocks":["A","B"],'
    '"pulley":"p1"}],"touching":[],"pushes":[],"springs":[],"tethers":[],"notes":[]}\n'
    "Example. Text: \"Two crates of 3 kg and 5 kg sit side by side on a floor with a coefficient of friction of 0.2. "
    "A worker pushes the 3 kg crate from the left with 40 N.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":0,'
    '"risesTo":"right","muS":0.2,"muK":0.2,"blocks":["A","B"],"joinsPrevious":false}],"blocks":[{"label":"A",'
    '"massKg":3,"on":"s1","onBlock":null,"muS":null,"muK":null,"shape":"block"},{"label":"B","massKg":5,"on":"s1","onBlock":null,'
    '"muS":null,"muK":null,"shape":"block"}],"pulleys":[],"ropes":[],"touching":[{"blocks":["A","B"]}],"pushes":[{"id":"f1",'
    '"block":"A","magnitudeN":40,"angleDeg":0}],"springs":[],"tethers":[],"notes":[{"kind":"assumed","about":"s1",'
    '"text":"One coefficient is given, so it is used for both."}]}\n'
    "Example. Text: \"A 2 kg mass hangs from a spring of stiffness 50 N/m and is released from the spring's natural "
    "length. It was thrown down at 1 m/s.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[],"blocks":[{"label":"A","massKg":2,'
    '"on":null,"onBlock":null,"muS":null,"muK":null,"shape":"block"}],"pulleys":[],"ropes":[],"touching":[],"pushes":[],'
    '"springs":[{"id":"k1","block":"A","kNPerM":50,"anchor":"ceiling","restM":null,"stretchM":0}],"tethers":[],'
    '"notes":[{"kind":"left out","about":"A","text":"A block hanging from a spring starts at rest, so the 1 m/s is left out."}]}\n'
    "Example. Text: \"A horizontal 40 N push holds a 2 kg book against a vertical wall. The coefficients of friction "
    "are 0.5 and 0.4.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":90,'
    '"risesTo":"right","muS":0.5,"muK":0.4,"blocks":["A"],"joinsPrevious":false}],"blocks":[{"label":"A","massKg":2,'
    '"on":"s1","onBlock":null,"muS":null,"muK":null,"shape":"block"}],"pulleys":[],"ropes":[],"touching":[],"pushes":[{"id":"f1",'
    '"block":"A","magnitudeN":40,"angleDeg":0}],"springs":[],"tethers":[],"notes":[{"kind":"assumed","about":"A",'
    '"text":"The book is block A."}]}\n'
    "Example. Text: \"A solid 1.5 kg ball rolls from rest down a 25 degree ramp with a coefficient of friction of 0.4.\" "
    "Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":25,'
    '"risesTo":"right","muS":0.4,"muK":0.4,"blocks":["A"],"joinsPrevious":false}],"blocks":[{"label":"A",'
    '"massKg":1.5,"on":"s1","onBlock":null,"muS":null,"muK":null,"shape":"ball"}],"pulleys":[],"ropes":[],'
    '"touching":[],"pushes":[],"springs":[],"tethers":[],"notes":[{"kind":"assumed","about":"A","text":"The ball is A."},'
    '{"kind":"assumed","about":"s1","text":"One coefficient is given, so it is used for both."}]}\n'
    "Example. Text: \"A 5 kg crate is held at rest on a frictionless ramp inclined at 40 degrees by a rope tied to a "
    "post at the top of the ramp.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":40,'
    '"risesTo":"right","muS":0,"muK":0,"blocks":["A"],"joinsPrevious":false}],"blocks":[{"label":"A","massKg":5,'
    '"on":"s1","onBlock":null,"muS":null,"muK":null,"shape":"block"}],"pulleys":[],"ropes":[],"touching":[],"pushes":[],'
    '"springs":[],"tethers":[{"id":"t1","block":"A","anchor":"top"}],"notes":[{"kind":"assumed","about":"A",'
    '"text":"The crate is block A."}]}\n'
    "Example. Text: \"A ball rolls down a ramp and knocks over a row of dominoes.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":30,"risesTo":"left",'
    '"muS":0.4,"muK":0.4,"blocks":["A"],"joinsPrevious":false},{"id":"s2","angleDeg":0,"risesTo":"right","muS":0.4,'
    '"muK":0.4,"blocks":[],"joinsPrevious":true}],"blocks":[{"label":"A","massKg":1,"on":"s1","onBlock":null,"muS":null,'
    '"muK":null,"shape":"ball"}],"pulleys":[],"ropes":[],"touching":[],"pushes":[],"springs":[],"tethers":[],'
    '"pieces":[{"id":"d1","kind":"dominoes","on":"s2","count":8,"rows":1,"massKg":0.1,"at":"middle"}],"notes":['
    '{"kind":"assumed","about":"A","text":"The ball is A, 1 kg."},{"kind":"assumed","about":"s1","text":"The ramp is '
    '30 degrees, with friction 0.4 so the ball rolls."},{"kind":"assumed","about":"d1","text":"The row has 8 dominoes '
    'of 0.1 kg."}]}\n'
    "Example. Text: \"A pendulum hangs from a rope tied to a post and swings back and forth.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[],"blocks":[{"label":"A","massKg":1,'
    '"on":null,"onBlock":null,"muS":null,"muK":null,"shape":"ball"}],"pulleys":[],"ropes":[],"touching":[],"pushes":[],'
    '"springs":[],"tethers":[{"id":"t1","block":"A","anchor":"stand","swingDeg":30,"lengthM":null}],"pieces":[],'
    '"notes":[{"kind":"assumed","about":"A","text":"The bob is a 1 kg ball, A."},{"kind":"assumed","about":"t1",'
    '"text":"It is let go 30 degrees from straight down."}]}\n'
    "Example. Text: \"Two boxes of different weights are dropped from the same height onto the ground.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":0,"risesTo":"right",'
    '"muS":0,"muK":0,"blocks":[],"joinsPrevious":false}],"blocks":[{"label":"A","massKg":1,"on":null,"onBlock":null,'
    '"muS":null,"muK":null,"shape":"block","above":"s1","heightM":5},{"label":"B","massKg":5,"on":null,"onBlock":null,'
    '"muS":null,"muK":null,"shape":"block","above":"s1","heightM":5}],"pulleys":[],"ropes":[],"touching":[],"pushes":[],'
    '"springs":[],"tethers":[],"pieces":[],"notes":[{"kind":"assumed","about":"A","text":"The boxes are A, 1 kg, and '
    'B, 5 kg."},{"kind":"assumed","about":null,"text":"Both start 5 m above the ground."}]}\n'
    "Example. Text: \"A seesaw with a heavy block on one side and a light ball on the other.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":0,"risesTo":"right",'
    '"muS":0.5,"muK":0.5,"blocks":["A","B"],"joinsPrevious":false,"seesaw":true,"pivotAt":0.5,"massKg":0}],"blocks":['
    '{"label":"A","massKg":10,"on":"s1","onBlock":null,"muS":null,"muK":null,"shape":"block"},{"label":"B","massKg":2,'
    '"on":"s1","onBlock":null,"muS":null,"muK":null,"shape":"ball"}],"pulleys":[],"ropes":[],"touching":[],"pushes":[],'
    '"springs":[],"tethers":[],"pieces":[],"notes":[{"kind":"assumed","about":"A","text":"The block is A, 10 kg, and '
    'the ball is B, 2 kg."},{"kind":"assumed","about":"s1","text":"The plank is light and tips about its middle."}]}\n'
    "Example. Text: \"A car drives off a ramp, jumps over a gap and lands on a platform.\" Sketch: "
    '{"startsFrom":"nothing","drawable":true,"reason":null,"g":9.8,"surfaces":[{"id":"s1","angleDeg":0,"risesTo":"right",'
    '"muS":0,"muK":0,"blocks":["A"],"joinsPrevious":false},{"id":"s2","angleDeg":20,"risesTo":"right","muS":0,"muK":0,'
    '"blocks":[],"joinsPrevious":true},{"id":"s3","angleDeg":0,"risesTo":"right","muS":0,"muK":0,"blocks":[],'
    '"joinsPrevious":false,"afterGap":true,"gapM":null,"heightM":0}],"blocks":[{"label":"A","massKg":1000,"on":"s1",'
    '"onBlock":null,"muS":null,"muK":null,"shape":"car","speedMps":15,"headingDeg":0}],"pulleys":[],"ropes":[],'
    '"touching":[],"pushes":[],"springs":[],"tethers":[],"pieces":[],"notes":[{"kind":"assumed","about":"A","text":'
    '"The car is A, 1000 kg, driving at 15 m/s."},{"kind":"assumed","about":"s2","text":"The ramp rises at 20 '
    'degrees."}]}'
    "\n\n"
    "Drawings. Sometimes the message comes with an image: the student's freehand drawing of the situation on a white "
    "page, and text (which may be empty) adds to it. The message then also holds imageSize, the image's [width, height] "
    "in pixels, and strokes, the student's pen strokes in the order they were drawn, each a list of [x, y] points on "
    "the image in pixels (x to the right and y down from the top left corner), cut down to the points that shape it. "
    "Read the drawing as a textbook diagram. A long straight line is a "
    "surface: a level one is a table or floor, a slanted one an incline, whose angle is how steep the line is on the "
    "page and whose risesTo is the side of its high end, and an upright one a wall, often hatched on its far side, "
    "whose risesTo is right when its blocks are drawn on its left. Two slanted lines meeting at a peak are a double "
    "incline. A box drawn against a wall rests on that wall. A "
    "square or rectangle is a block, and a circle resting on a line away from its ends is a ball (a cylinder when the "
    "drawing or the text says so or marks its axle with a dot at its centre, a ring when it is drawn as two circles one "
    "inside the other or called a hoop); label the blocks A, B, C, D from left to right (higher first when one is above "
    "another), unless the drawing writes its own names. A block drawn on a line rests on that surface, a block drawn on "
    "top of a block sits on it, and a block drawn below a pulley hangs from it. A small circle at the end of a line, or "
    "at the corner where two lines meet, is a pulley at that end; a circle on its own near the top is a ceiling pulley; a "
    "mass written in or right beside a pulley's circle is that pulley's massKg. "
    "A line from a block to a pulley and on to another block is a rope; a rope is often drawn only up to the pulley, so "
    "tie a block on a surface to the block hanging beside the same pulley. A line from a block to the end of its "
    "surface, to a wall or a peg there, or up to the ceiling, with no pulley, is a tether tied there; a short hatched "
    "line or a dot at its far end is the post or the ceiling. A zigzag or coil is a spring. An arrow that "
    "starts at a block and is labelled F, P or a value in N is a push in the direction it points; an arrow labelled mg, "
    "W, N, T, f or friction is a force AnySics works out itself, so leave it out with a note such as \"AnySics works out "
    "gravity and the normal force itself.\" An unlabelled arrow on a block that is not straight down is a push. "
    "The message may hold labels: text the student typed onto the drawing, each with its position on the image in "
    "pixels (x to the right, y down), which you see printed there too; a label is a value or name for the element "
    "nearest it. "
    "Handwritten values next to an element are its values: 2 kg, 30°, θ = 25, μ = 0.2, μs and μk, 10 N, k = 50 N/m, "
    "and they win over what the page shows (a slope drawn at 27 degrees with 30° written beside it is 30). With no "
    "angle written, measure the line on the page, round it to 5 degrees and say so in an assumed note. Hand drawings "
    "are rough: a line that wobbles is still straight, a box that does not quite touch the line still rests on it, a "
    "corner left open is still closed. Text in the message, when there is any, wins over the drawing. A drawing always "
    "describes a situation of its own: set startsFrom nothing. When nothing in the drawing reads as blocks and "
    "surfaces, set drawable false and say in reason what AnySics could not make out, such as \"AnySics could not find a "
    "block in the drawing, so draw one as a box.\"\n\n"
    "With a drawing, the answer also holds drawn: where on the image each surface, block and pulley of your sketch is "
    "drawn, so that AnySics builds the board where the student drew it. One entry per element: of is its id or label "
    "(s1, A, p1, t1), and points are in image pixels, x and y as in the strokes: a surface's two ends, left end first (a "
    "wall's foot first); the "
    "middle of a block's box, or of its circle for a ball, cylinder or ring; the middle of a pulley's circle; a "
    "tether's two ends, its post or ceiling end first. Take them from the strokes: the first and last points "
    "of the stroke that draws a line, the middle of the points of the stroke that draws a box or a circle. An element "
    "you added that is not drawn has no entry."
)
# The schema goes in the prompt, not in a structured output: the API refuses to compile a sketch's schema into a
# grammar ("The compiled grammar is too large"), so the answer is checked when it arrives and asked again if need be.
SKETCH_SYSTEM = f"{DESCRIBE_SYSTEM}\n\nThe JSON schema of the answer:\n{llm.schema_text(Sketch)}"
DRAWING_SYSTEM = f"{DESCRIBE_SYSTEM}\n\nThe JSON schema of the answer:\n{llm.schema_text(DrawnSketch)}"
# What the AI is told when its reply held no JSON object.
NOT_JSON = "The answer was not one JSON object: answer with the sketch alone, as one JSON object."


class DescribeError(Exception):
    """The AI's answer could not be read as a sketch, even after a second try."""


@dataclass
class Described:
    drawable: bool
    reason: str | None = None
    scene: Scene | None = None
    notes: list[Note] = field(default_factory=list)
    startsFrom: str = "nothing"
    sketch: Sketch | None = None
    attempts: int = 1
    problems: list[str] = field(default_factory=list)

    def response(self) -> dict:
        return {"drawable": self.drawable, "reason": self.reason, "scene": self.scene.model_dump() if self.scene else None,
                "notes": [note.dump() for note in self.notes], "startsFrom": self.startsFrom}


UPPER = {"label", "block", "onBlock"}
LOWER = {"risesTo", "end", "anchor", "kind", "startsFrom", "at"}


def _normalize(answer):
    """The AI's answer with labels in capitals and enum values in lower case, so "a" is read as A and "Top" as top."""
    if isinstance(answer, list):
        return [_normalize(item) for item in answer]
    if not isinstance(answer, dict):
        return answer
    out = {}
    for key, value in answer.items():
        if key in UPPER and isinstance(value, str):
            value = value.upper()
        elif key == "blocks" and isinstance(value, list):
            value = [item.upper() if isinstance(item, str) else _normalize(item) for item in value]
        elif key in LOWER and isinstance(value, str):
            value = value.lower()
        else:
            value = _normalize(value)
        out[key] = value
    return out


def current_sketch(scene: Scene | None) -> dict | None:
    """What the board holds, as the AI writes it; None for an empty board."""
    if scene is None or not (scene.bodies or scene.surfaces or scene.pulleys):
        return None
    return read_back(scene).model_dump()


def request_text(text: str, current: Scene | None, previous: dict | None = None, problems: list[str] | None = None,
                 labels: list[dict] | None = None, strokes: list | None = None, size: tuple[float, float] | None = None) -> str:
    body: dict = {"text": text, "currentSketch": current_sketch(current)}
    if labels:
        body["labels"] = labels
    if size is not None:
        body["imageSize"] = [round(size[0]), round(size[1])]
    if strokes:
        body["strokes"] = strokes
    if problems:
        body["problems"] = problems
    if previous is not None:
        body["previousSketch"] = previous
    return json.dumps(body, ensure_ascii=False)


def read_image(data: str) -> tuple[str, str]:
    """The media type and base64 data of a drawing sent as a data URL (or as bare base64, taken as a PNG)."""
    data = data.strip()
    media = "image/png"
    if data.startswith("data:"):
        head, _, data = data.partition(",")
        media = head[5:].split(";")[0] or media
        if ";base64" not in head:
            raise ValueError("The drawing must be base64.")
    if media not in ("image/png", "image/jpeg", "image/webp"):
        raise ValueError("The drawing must be a PNG, JPEG or WebP image.")
    data = "".join(data.split())
    try:
        base64.b64decode(data[:64] + "=" * (-len(data[:64]) % 4), validate=True)
    except ValueError as exc:
        raise ValueError("The drawing is not readable base64.") from exc
    return media, data


def image_size(image: tuple[str, str] | None) -> tuple[int, int] | None:
    """A PNG drawing's width and height in pixels, from its header; None for anything else."""
    if image is None or image[0] != "image/png":
        return None
    try:
        head = base64.b64decode(image[1][:32])
    except ValueError:
        return None
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        return None
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def ask(text: str, current: Scene | None, key: str, previous: dict | None = None, problems: list[str] | None = None,
        image: tuple[str, str] | None = None, labels: list[dict] | None = None, strokes: list | None = None,
        size: tuple[float, float] | None = None) -> dict:
    """One call to the AI; the raw sketch it answers (a dict), or `llm.NotJSON` when the reply holds none. A drawing
    goes first, as the image the text is about, and the answer then also says where each element is drawn."""
    content: str | list = request_text(text, current, previous, problems, labels, strokes, size)
    if image is not None:
        content = [{"type": "image", "source": {"type": "base64", "media_type": image[0], "data": image[1]}},
                   {"type": "text", "text": content}]
    response = llm.client_for_key(key).messages.create(
        model=llm.MODEL, max_tokens=DESCRIBE_MAX_TOKENS, system=DRAWING_SYSTEM if image is not None else SKETCH_SYSTEM,
        messages=[{"role": "user", "content": content}],
        output_config={"effort": DESCRIBE_EFFORT},
    )
    return _normalize(llm._json_answer(response))


def _parse(raw: dict, drawn: bool = False) -> tuple[Sketch | None, str | None]:
    try:
        if drawn:
            # Where things are drawn only helps: an answer without it is still a sketch.
            return DrawnSketch.model_validate({"drawn": [], **raw} if isinstance(raw, dict) else raw), None
        return Sketch.model_validate(raw), None
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(part) for part in first.get("loc", ()))
        return None, f"The answer does not fit the format at {where}: {first.get('msg', 'invalid')}."


def _leave_out(drawing: Drawing) -> Drawing:
    """A scene the validator still refuses: drop the elements it names, one at a time, telling the student each time."""
    scene = drawing.scene.model_copy(deep=True)
    for _ in range(12):
        issues = validate_scene(scene)
        if not issues:
            break
        issue = next((item for item in issues if item.elementId), None)
        if issue is None:
            break
        target = issue.elementId
        drawing.notes.append(Note("left out", issue.message, None))
        if any(body.id == target for body in scene.bodies):
            scene.bodies = [body for body in scene.bodies if body.id != target]
            scene.bodies = [body.model_copy(update={"onBodyId": None, "x": 600.0, "y": 260.0}) if body.onBodyId == target else body for body in scene.bodies]
            scene.ropes = [rope for rope in scene.ropes if target not in (rope.fromBodyId, rope.toBodyId)]
            scene.appliedForces = [force for force in scene.appliedForces if force.bodyId != target]
            scene.springs = [spring for spring in scene.springs if spring.bodyId != target]
            scene.tethers = [tether for tether in scene.tethers if tether.bodyId != target]
        else:
            # A rope, pulley, push, spring, tether, row of pieces or surface: remove it and whatever hangs on it.
            scene.ropes = [rope for rope in scene.ropes if target not in (rope.id, rope.pulleyId)]
            scene.pulleys = [pulley for pulley in scene.pulleys if pulley.id != target]
            scene.appliedForces = [force for force in scene.appliedForces if force.id != target]
            scene.springs = [spring for spring in scene.springs if spring.id != target]
            scene.tethers = [tether for tether in scene.tethers if tether.id != target]
            scene.pieces = [pieces for pieces in scene.pieces if pieces.id != target]
            if any(surface.id == target for surface in scene.surfaces):
                scene.surfaces = [surface.model_copy(update={"gapFrom": None}) if surface.gapFrom == target else surface
                                  for surface in scene.surfaces if surface.id != target]
                scene.bodies = [body for body in scene.bodies if body.surfaceId != target]
                scene.pieces = [pieces for pieces in scene.pieces if pieces.surfaceId != target]
                kept = {body.id for body in scene.bodies}
                scene.tethers = [tether for tether in scene.tethers if tether.bodyId in kept]
                scene.ropes = [rope for rope in scene.ropes if rope.fromBodyId in kept and rope.toBodyId in kept]
                scene.appliedForces = [force for force in scene.appliedForces if force.bodyId in kept]
                scene.springs = [spring for spring in scene.springs if spring.bodyId in kept]
    known = {element.id for group in (scene.bodies, scene.surfaces, scene.pulleys, scene.ropes, scene.appliedForces, scene.springs, scene.tethers, scene.pieces)
             for element in group}
    for note in drawing.notes:
        if note.elementId not in known:
            note.elementId = None
    drawing.scene = scene
    return drawing


def _finish(sketch: Sketch, drawing: Drawing, attempts: int, frame: Frame | None = None) -> Described:
    if drawing.problems:
        logger.warning("Describe kept problems after %d attempt(s): %s", attempts, "; ".join(drawing.problems))
        drawing = _leave_out(drawing)
    if not drawing.scene.bodies:
        return Described(drawable=False, reason="AnySics couldn't draw a block from that, so describe the blocks and what holds them.",
                         startsFrom=sketch.startsFrom, sketch=sketch, attempts=attempts, problems=drawing.problems)
    if frame is not None and isinstance(sketch, DrawnSketch):
        drawing = place_as_drawn(drawing, sketch.drawn, frame)
    answer = solve(drawing.scene)
    if not answer.supported and answer.reason:
        if moves_on_its_own(drawing.scene):
            # Analyze still plays such a scene out; only Claude's forces at the start are missing.
            drawing.notes.append(Note("simplified", f"Analyze plays this out, but {answer.reason[0].lower()}{answer.reason[1:]}", None))
        else:
            drawing.notes.append(Note("left out", f"Analyze can't solve this yet: {answer.reason}", None))
    return Described(drawable=True, scene=drawing.scene, notes=drawing.notes, startsFrom=sketch.startsFrom, sketch=sketch,
                     attempts=attempts, problems=drawing.problems)


def clean_labels(labels: list | None) -> list[dict]:
    """The labels typed on a drawing, as {text, x, y} with the position rounded; anything else is dropped."""
    out = []
    for label in (labels or [])[:40]:
        if isinstance(label, dict) and isinstance(label.get("text"), str) and label["text"].strip() \
                and all(isinstance(label.get(axis), (int, float)) for axis in ("x", "y")):
            out.append({"text": label["text"].strip()[:40], "x": round(float(label["x"])), "y": round(float(label["y"]))})
    return out


def describe(text: str, current: Scene | None, key: str, image: tuple[str, str] | None = None,
             strokes: list | None = None, labels: list | None = None, frame: Frame | None = None) -> Described:
    """The scene the text describes (a change to `current` when the text asks for one), with notes for the student.

    With `image` (media type, base64), the student drew the situation: the AI reads the drawing, with the text as a
    caption and the `strokes` (the drawing's pen strokes, as lists of [x, y] image points) to place what it reads, and
    the board is not sent since a drawing is a situation of its own. In stub mode the strokes are read by simple rules
    instead, see `app.strokes`. With `frame` (where the image sits on the board), the scene is built where each element
    was drawn.
    """
    labels = clean_labels(labels)
    drawing_given = image is not None or bool(strokes)
    if drawing_given:
        current = None
    if llm.stub_mode():
        from app.reader import read
        if drawing_given:
            from app.strokes import read_strokes
            sketch = read_strokes(strokes or [], text, labels)
        else:
            sketch = read(text, current)
        if not sketch.drawable:
            return Described(drawable=False, reason=sketch.reason, startsFrom=sketch.startsFrom, sketch=sketch)
        return _finish(sketch, lay_out(sketch), 1, frame)

    drawn = image is not None
    size = ((frame.width, frame.height) if frame is not None else image_size(image)) if drawn else None
    shapes = outline(strokes) if drawn else None
    try:
        raw = ask(text, current, key, image=image, labels=labels, strokes=shapes, size=size)
        sketch, error = _parse(raw, drawn)
    except llm.NotJSON as exc:
        logger.info("Describe got no sketch: %s", exc)
        raw, sketch, error = None, None, NOT_JSON
    if sketch is not None and not sketch.drawable:
        return Described(drawable=False, reason=(sketch.reason or "AnySics can't draw that situation.").strip(), startsFrom=sketch.startsFrom, sketch=sketch)
    drawing = lay_out(sketch) if sketch is not None else None
    problems = [error] if error else drawing.problems
    if not problems:
        return _finish(sketch, drawing, 1, frame)

    logger.info("Describe asks again: %s", "; ".join(problems))
    try:
        raw = ask(text, current, key, previous=raw, problems=problems, image=image, labels=labels, strokes=shapes, size=size)
        second, error = _parse(raw, drawn)
    except llm.NotJSON as exc:
        second, error = None, str(exc)
    if second is None:
        if sketch is None:
            raise DescribeError(error)
        return _finish(sketch, drawing, 2, frame)
    if not second.drawable:
        return Described(drawable=False, reason=(second.reason or "AnySics can't draw that situation.").strip(), startsFrom=second.startsFrom, sketch=second, attempts=2)
    return _finish(second, lay_out(second), 2, frame)
