/*
 * IronPulse exercise guides (Today page only).
 *
 * Original animated SVG movement pictograms + beginner instructions for
 * every library exercise. No external images, fonts, or links — works
 * offline. Optional video links are a deliberate future addition.
 *
 * Guide shape: [pattern, step1, step2, step3, feel, avoid]
 *   step1 = set-up, step2 = movement, step3 = breathing / tempo.
 */
(function (global) {
  "use strict";

  /* ---------- animated pictograms ----------
   * Simple athlete figure: head (accent), torso/limbs (currentColor,
   * set to the navy token by CSS so dark mode flips automatically).
   * Animated groups carry gp-* classes; CSS loops the key motion and
   * freezes everything under prefers-reduced-motion. */
  function fig(inner) {
    return '<svg class="guide-svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
      '<line class="gp-ground" x1="6" y1="56" x2="58" y2="56"/>' + inner + "</svg>";
  }
  function head(cx, cy) {
    return '<circle class="gp-head" cx="' + cx + '" cy="' + cy + '" r="4.2"/>';
  }
  function limb(x1, y1, x2, y2, cls) {
    return '<line class="gp-limb' + (cls ? " " + cls : "") + '" x1="' + x1 +
      '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>';
  }
  function torso(x1, y1, x2, y2) {
    return '<line class="gp-torso" x1="' + x1 + '" y1="' + y1 +
      '" x2="' + x2 + '" y2="' + y2 + '"/>';
  }

  var PATTERNS = {
    run: fig(
      '<g class="gp-bob">' + head(36, 12) + torso(34, 17, 30, 32) +
      '<g class="gp-swing-a" style="transform-origin:30px 32px">' +
        limb(30, 32, 40, 42) + limb(40, 42, 38, 54) + "</g>" +
      '<g class="gp-swing-b" style="transform-origin:30px 32px">' +
        limb(30, 32, 21, 40) + limb(21, 40, 26, 50) + "</g>" +
      '<g class="gp-swing-b" style="transform-origin:33px 20px">' +
        limb(33, 20, 42, 27) + limb(42, 27, 38, 33) + "</g>" +
      '<g class="gp-swing-a" style="transform-origin:33px 20px">' +
        limb(33, 20, 25, 28) + limb(25, 28, 30, 34) + "</g></g>"),
    sprint: fig(
      '<g class="gp-bob-fast">' + head(42, 11) + torso(40, 16, 31, 30) +
      '<g class="gp-swing-a" style="transform-origin:31px 30px">' +
        limb(31, 30, 43, 36) + limb(43, 36, 42, 50) + "</g>" +
      '<g class="gp-swing-b" style="transform-origin:31px 30px">' +
        limb(31, 30, 19, 38) + limb(19, 38, 12, 34) + "</g>" +
      '<g class="gp-swing-b" style="transform-origin:38px 19px">' +
        limb(38, 19, 48, 24) + limb(48, 24, 44, 31) + "</g>" +
      '<g class="gp-swing-a" style="transform-origin:38px 19px">' +
        limb(38, 19, 29, 27) + limb(29, 27, 35, 32) + "</g></g>" +
      '<line class="gp-speed" x1="4" y1="24" x2="16" y2="24"/>' +
      '<line class="gp-speed" x1="2" y1="34" x2="13" y2="34"/>'),
    squat: fig(
      '<g class="gp-squat">' + head(34, 10) + torso(33, 15, 29, 30) +
      limb(33, 19, 43, 24) + limb(43, 24, 43, 31) +
      '<circle class="gp-weight" cx="43" cy="34" r="4"/>' +
      limb(29, 30, 38, 40) + limb(38, 40, 37, 54) +
      limb(29, 30, 21, 41) + limb(21, 41, 22, 54) + "</g>"),
    hinge: fig(
      '<g class="gp-hinge" style="transform-origin:28px 34px">' +
        head(44, 18) + torso(41, 22, 28, 34) +
        limb(39, 25, 42, 40) + '<circle class="gp-weight" cx="43" cy="44" r="4"/></g>' +
      limb(28, 34, 27, 45) + limb(27, 45, 27, 55) +
      limb(28, 34, 33, 45) + limb(33, 45, 34, 55)),
    lunge: fig(
      '<g class="gp-lunge">' + head(32, 9) + torso(32, 14, 32, 29) +
      limb(32, 18, 25, 27) + limb(32, 18, 39, 27) +
      limb(32, 29, 43, 39) + limb(43, 39, 43, 54) +
      limb(32, 29, 21, 42) + limb(21, 42, 17, 54) + "</g>"),
    step: fig(
      '<rect class="gp-box" x="38" y="40" width="18" height="16" rx="2"/>' +
      '<g class="gp-step">' + head(30, 9) + torso(30, 14, 30, 28) +
      limb(30, 18, 22, 26) + limb(30, 18, 38, 24) +
      limb(30, 28, 42, 34) + limb(42, 34, 45, 40) +
      limb(30, 28, 24, 42) + limb(24, 42, 24, 54) + "</g>"),
    push: fig(
      head(18, 26) + torso(22, 29, 42, 36) +
      limb(42, 36, 54, 48) + limb(54, 48, 57, 55) +
      '<g class="gp-press" style="transform-origin:24px 30px">' +
        limb(24, 30, 22, 44) + limb(22, 44, 22, 55) + "</g>"),
    pull: fig(
      '<line class="gp-bar" x1="14" y1="10" x2="50" y2="10"/>' +
      '<g class="gp-pull">' + head(32, 20) + torso(32, 25, 32, 40) +
      limb(32, 27, 24, 12) + limb(32, 27, 40, 12) +
      limb(32, 40, 28, 52) + limb(32, 40, 37, 52) + "</g>"),
    calf: fig(
      '<rect class="gp-box" x="20" y="50" width="26" height="6" rx="2"/>' +
      '<g class="gp-rise">' + head(33, 9) + torso(33, 14, 33, 29) +
      limb(33, 18, 26, 27) + limb(33, 18, 41, 25) +
      limb(33, 29, 31, 40) + limb(31, 40, 31, 50) +
      limb(33, 29, 36, 40) + limb(36, 40, 37, 50) + "</g>"),
    iso: fig(
      '<line class="gp-wall" x1="18" y1="8" x2="18" y2="56"/>' +
      head(25, 13) + torso(24, 18, 24, 34) +
      limb(24, 22, 32, 30) +
      limb(24, 34, 40, 34) + limb(40, 34, 40, 54) +
      '<circle class="gp-pulse-dot" cx="47" cy="24" r="3"/>'),
    plank: fig(
      head(14, 34) + torso(18, 37, 40, 42) +
      limb(20, 38, 18, 50) + limb(18, 50, 26, 50) +
      limb(40, 42, 52, 50) + limb(52, 50, 56, 55) +
      '<circle class="gp-pulse-dot" cx="32" cy="30" r="3"/>'),
    rotate: fig(
      '<ellipse class="gp-mat" cx="32" cy="50" rx="24" ry="4"/>' +
      head(24, 38) + torso(27, 41, 38, 46) +
      limb(38, 46, 50, 50) + limb(38, 46, 46, 42) +
      '<g class="gp-open" style="transform-origin:29px 42px">' +
        limb(29, 42, 16, 30) + "</g>" +
      limb(29, 42, 40, 50)),
    stretch: fig(
      '<g class="gp-breathe" style="transform-origin:32px 44px">' +
        head(38, 16) + torso(36, 21, 30, 36) +
        '<g class="gp-reach" style="transform-origin:35px 24px">' +
          limb(35, 24, 47, 14) + "</g>" +
        limb(30, 36, 44, 44) + limb(44, 44, 44, 54) +
        limb(30, 36, 19, 47) + limb(19, 47, 14, 54) + "</g>"),
    jump: fig(
      '<g class="gp-jump">' + head(32, 12) + torso(32, 17, 32, 31) +
      '<g class="gp-arms-up" style="transform-origin:32px 20px">' +
        limb(32, 20, 23, 12) + limb(32, 20, 41, 12) + "</g>" +
      limb(32, 31, 26, 43) + limb(26, 43, 25, 52) +
      limb(32, 31, 38, 43) + limb(38, 43, 39, 52) + "</g>" +
      '<line class="gp-speed" x1="14" y1="50" x2="22" y2="50"/>' +
      '<line class="gp-speed" x1="42" y1="50" x2="50" y2="50"/>'),
    carry: fig(
      '<g class="gp-bob">' + head(32, 9) + torso(32, 14, 32, 29) +
      limb(32, 18, 25, 32) + '<circle class="gp-weight" cx="24" cy="37" r="4.5"/>' +
      limb(32, 18, 39, 32) + '<circle class="gp-weight" cx="40" cy="37" r="4.5"/>' +
      '<g class="gp-swing-a" style="transform-origin:32px 29px">' +
        limb(32, 29, 38, 41) + limb(38, 41, 37, 54) + "</g>" +
      '<g class="gp-swing-b" style="transform-origin:32px 29px">' +
        limb(32, 29, 26, 41) + limb(26, 41, 27, 54) + "</g></g>"),
    balance: fig(
      '<g class="gp-sway" style="transform-origin:32px 54px">' +
        head(32, 9) + torso(32, 14, 32, 29) +
        limb(32, 18, 21, 22) + limb(32, 18, 43, 22) +
        limb(32, 29, 32, 42) + limb(32, 42, 32, 54) +
        '<g class="gp-reach-leg" style="transform-origin:32px 29px">' +
          limb(32, 29, 45, 38) + limb(45, 38, 52, 36) + "</g></g>"),
    recovery: fig(
      '<circle class="gp-wheel" cx="20" cy="46" r="9"/>' +
      '<circle class="gp-wheel" cx="46" cy="46" r="9"/>' +
      limb(20, 46, 32, 34) + limb(32, 34, 46, 46) + limb(20, 46, 40, 34) +
      head(36, 14) + torso(35, 19, 30, 31) +
      limb(34, 22, 42, 31) +
      '<g class="gp-pedal" style="transform-origin:32px 42px">' +
        limb(30, 31, 36, 42) + "</g>"),
    core: fig(
      '<ellipse class="gp-mat" cx="32" cy="50" rx="25" ry="4"/>' +
      head(16, 42) + torso(20, 45, 36, 46) +
      '<g class="gp-reach" style="transform-origin:22px 45px">' +
        limb(22, 45, 14, 34) + "</g>" +
      '<g class="gp-leg-lower" style="transform-origin:36px 46px">' +
        limb(36, 46, 48, 38) + limb(48, 38, 56, 40) + "</g>" +
      limb(36, 46, 44, 42) + limb(44, 42, 44, 50))
  };

  /* ---------- guide content for every library exercise ---------- */
  var GUIDES = {
    /* Run */
    "Easy run (conversational)": ["run",
      "Start with 3–5 minutes of brisk walking, then ease into a gentle jog.",
      "Run at a pace where you can speak in full sentences. Walk for a minute whenever that stops being true.",
      "Breathe relaxed and rhythmic; keep steps short and light, landing under your body.",
      "Easy effort in your legs and lungs — you should finish feeling you could do more.",
      "Letting the pace creep up until it becomes a workout. Easy means easy."],
    "Run–walk intervals": ["run",
      "Warm up with a few minutes of walking, then pick your run/walk rhythm (for example 2 minutes run, 1 minute walk).",
      "Run the run parts easy, walk the walk parts briskly. Repeat for the full time.",
      "Use the walks to bring your breathing fully back down before the next run.",
      "Controlled effort that never spikes — fresh legs at the end.",
      "Running the run parts too fast, so each interval gets harder than the last."],
    "Long slow run": ["run",
      "Start slower than feels necessary; the first 10 minutes should feel almost too easy.",
      "Hold a conversational pace the whole way. Run–walk breaks are part of the plan, not a failure.",
      "Steady breathing, relaxed shoulders, short light steps. Time on feet is the goal.",
      "Deep, gentle tiredness in the legs by the end — never breathlessness.",
      "Chasing pace or distance. The long run builds endurance by being slow."],
    "Tempo run": ["run",
      "Warm up 8–10 minutes easy, with a few short strides before you start.",
      "Build to 'comfortably hard': you can speak in short phrases, not full sentences. Hold it steady.",
      "Rhythmic breathing, tall posture, quick light steps. Cool down easy afterwards.",
      "Sustained effort in legs and lungs that feels controlled, not desperate.",
      "Starting at race pace. Tempo should feel strong but always in control."],
    "12-minute benchmark run": ["run",
      "Warm up first with the walk. Pick a flat, repeatable route or track so every Test Day is comparable.",
      "Run–walk briskly for exactly 12 minutes: strong and controlled, short phrases only — never an all-out sprint. Note the distance covered.",
      "Keep form tall and relaxed; walk breaks are fine. Stop if anything hurts, and log the kilometres in the prefilled set.",
      "A honest, repeatable effort — the number matters less than using the same effort each test.",
      "Going out too fast and fading, or racing it. This is a benchmark, not a race."],
    "Strides (20s pickups)": ["sprint",
      "Only after an easy run warm-up, on a flat, clear stretch of ground.",
      "Accelerate smoothly for about 20 seconds to fast-but-relaxed, then ease off and walk back fully.",
      "Breathe freely; think tall, quick feet, relaxed face and hands.",
      "Springy and fast without straining — like showing off good form.",
      "Sprinting all-out or skipping the walk-back recovery between reps."],
    "Hill repeats": ["sprint",
      "Warm up well, then find a moderate hill you can run up in the set time.",
      "Drive up the hill with strong arm swing and quick steps; jog or walk down to recover fully.",
      "Breathe hard on the way up, settle it completely on the way down.",
      "Power in glutes and calves, effort that fades before the top if you pace it right.",
      "Leaning from the waist or bounding. Stay tall and drive the knees."],

    "Treadmill": ["run",
      "Start the belt at a walk, hold the rails only while you find your balance, then set an easy speed and a slight incline if you like.",
      "Run tall in the middle of the belt at a conversational pace. Log the minutes and kilometres the console shows.",
      "Breathe relaxed and rhythmic; keep steps short and light, landing under your body.",
      "Easy effort in legs and lungs — the belt should never drag you faster than planned.",
      "Holding the rails while running, which changes your form and fakes the pace."],
    /* Strength */
    "Squat": ["squat",
      "Stand with feet about shoulder-width apart, toes turned slightly out, arms in front or a bar resting on your upper back.",
      "Sit your hips down and back as if into a chair, knees tracking over toes, then push through your whole foot to stand tall.",
      "Breathe in as you lower over about 2 seconds, out as you stand. Start bodyweight; add load only when every rep looks the same.",
      "Thighs and glutes working hard; heels stay glued to the floor.",
      "Knees caving inwards, heels lifting, or rounding your back at the bottom."],
    "Goblet squat": ["squat",
      "Hold a dumbbell or kettlebell at your chest, feet about shoulder-width, toes slightly out.",
      "Sit your hips down between your heels, knees tracking over toes, then stand by pushing the floor away.",
      "Breathe in as you lower (about 2 seconds), out as you stand.",
      "Thighs and glutes working; chest stays tall throughout.",
      "Knees caving inwards or heels lifting off the floor."],
    "Romanian deadlift": ["hinge",
      "Hold weights in front of your thighs, feet hip-width, knees soft.",
      "Push your hips back and slide the weights down your legs until you feel a hamstring stretch, then stand by squeezing your glutes.",
      "Breathe in going down slowly, out as you stand. Back stays flat throughout.",
      "A deep stretch and load in the hamstrings and glutes.",
      "Rounding your back or turning it into a squat by bending the knees a lot."],
    "Deadlift": ["hinge",
      "Stand with the bar or weights over your mid-foot, feet hip-width, grip just outside your knees.",
      "Brace, flatten your back, and push the floor away, keeping the weight sliding close to your legs until you stand tall.",
      "Breathe in and brace before each rep; lower by pushing hips back first, then bending knees.",
      "Glutes, hamstrings, and back working together; the bar never drifts away from you.",
      "Rounding your back or jerking the weight off the floor. Every rep starts still."],
    "Bulgarian split squat": ["lunge",
      "Stand in a split stance with your back foot resting on a bench or step behind you.",
      "Lower straight down until your front thigh is near parallel, then drive through the whole front foot to stand.",
      "Slow 2-second lowering, breathe out on the way up. Finish one side, then switch.",
      "Front-leg thigh and glute doing almost all the work.",
      "Pushing off the back leg or letting the front knee cave inwards."],
    "Step-up (knee height)": ["step",
      "Face a box or step about knee height, whole foot planted on top.",
      "Drive through the top foot to stand tall on the box, then lower slowly with control. Finish one side, then switch.",
      "Breathe out as you drive up; take about 3 seconds to lower.",
      "Glute and thigh of the top leg; minimal push from the floor leg.",
      "Bouncing off the bottom foot to cheat the rep."],
    "Hip thrust": ["hinge",
      "Upper back against a bench, feet flat, weight across your hips if using one.",
      "Drive through your heels to lift your hips until thighs and torso form a straight line, pause, lower slowly.",
      "Breathe out and squeeze your glutes hard at the top for a second.",
      "Glutes at the top, with ribs down and chin slightly tucked.",
      "Arching your lower back to get higher instead of using your glutes."],
    "Leg press": ["squat",
      "Sit with your whole foot on the plate, feet about shoulder-width.",
      "Lower the plate until knees bend comfortably deep, then press away without locking your knees hard.",
      "Breathe in as it lowers, out as you press. Keep your back pressed into the pad.",
      "Thighs and glutes, with even pressure through the whole foot.",
      "Letting your lower back round off the pad at the bottom."],
    "Walking lunge": ["lunge",
      "Stand tall with space to walk forwards, weights at your sides if using them.",
      "Step forwards into a long lunge, lower the back knee towards the floor, then drive through the front foot into the next step.",
      "Breathe in as you lower, out as you drive. Torso stays tall.",
      "Front thigh and glute each step; steady balance throughout.",
      "Short, wobbly steps with the knee caving inwards."],
    "Single-leg Romanian deadlift": ["balance",
      "Stand on one leg, soft knee, weight in the opposite hand if using one.",
      "Hinge at the hip, reaching the free leg straight behind you until torso and leg form a seesaw, then return to standing.",
      "Move slowly, breathing out as you stand. Touch a wall for balance if needed.",
      "Hamstring and glute of the standing leg, ankle working to stabilise.",
      "Twisting your hips open or rushing and wobbling through reps."],
    "Incline bench press": ["push",
      "Lie on a bench set to a low incline, shoulder blades pinned into the pad, feet planted.",
      "Lower the weights to your upper chest with control, then press up and slightly back.",
      "Breathe in as you lower, out as you press. Same path every rep.",
      "Chest, front shoulders, and triceps.",
      "Bouncing the weights off your chest or flaring elbows wide."],
    "Bench press": ["push",
      "Lie flat, shoulder blades squeezed into the bench, feet planted firmly.",
      "Lower the bar or dumbbells to mid-chest, then press up in a consistent path.",
      "Breathe in on the way down, out as you press. Wrists straight and stacked.",
      "Chest, shoulders, and triceps working together.",
      "Lifting your hips off the bench to force a rep up."],
    "Chest press": ["push",
      "Sit tall with shoulder blades pulled back into the pad, handles at mid-chest height, feet planted.",
      "Press the handles forward until arms are nearly straight, then return slowly until you feel a gentle chest stretch.",
      "Breathe out as you press, in as you return. Keep wrists straight and shoulders down away from your ears.",
      "Chest doing the work, front shoulders and triceps helping.",
      "Shrugging up to your ears or letting the weights slam back between reps."],
    "Overhead press": ["push",
      "Stand tall, weights at shoulder height, glutes and stomach braced.",
      "Press the weights overhead until arms are straight by your ears, then lower with control.",
      "Breathe out as you press; keep ribs down so your back doesn't arch.",
      "Shoulders and triceps, with your whole body staying rigid.",
      "Leaning back and turning it into a standing bench press."],
    "Shoulder press": ["push",
      "Sit or stand tall, weights at shoulder height, ribs down and glutes tight.",
      "Press the weights up until arms are nearly straight overhead, then lower slowly to shoulder height.",
      "Breathe out as you press, in as you lower. Keep wrists stacked over elbows.",
      "Shoulders doing the work, triceps helping at the top.",
      "Shrugging to your ears or arching your back to finish a rep."],
    "Bicep curl": ["pull",
      "Stand tall holding dumbbells or a bar, elbows tucked at your sides, palms facing forwards.",
      "Curl the weight up by bending only at the elbows, squeeze briefly, then lower slowly to straight arms.",
      "Breathe out as you curl, in as you lower. Take about 3 seconds on the way down.",
      "Front of the upper arm (biceps) burning, forearms assisting.",
      "Swinging your torso or letting elbows drift forwards to cheat the weight up."],
    "Lat pulldown": ["pull",
      "Sit tall, grip the bar wider than shoulders, thighs secured under the pad.",
      "Pull the bar to your upper chest by driving elbows down to your ribs, then let it rise to a full stretch.",
      "Breathe out as you pull, in as it rises. No swinging.",
      "The big back muscles under your armpits (lats) and biceps.",
      "Yanking with body momentum or pulling behind your neck."],
    "Seated cable row": ["pull",
      "Sit tall with a slight knee bend, grip the handle, arms straight to start.",
      "Pull the handle to your stomach, squeezing shoulder blades together, then return slowly.",
      "Breathe out as you pull, in as you reach forwards. Torso stays still.",
      "Mid-back and shoulder blades squeezing at the finish.",
      "Rocking your torso back and forth to move the weight."],
    "Pull-up / assisted pull-up": ["pull",
      "Hang from the bar with an overhand grip, shoulders active (not fully relaxed). Use a band or machine assist if needed.",
      "Pull your chest towards the bar until your chin clears it, then lower to a full hang slowly.",
      "Breathe out as you pull, in as you lower. No kicking.",
      "Back and biceps; a strong squeeze at the top.",
      "Half reps — always return to straight arms at the bottom."],
    "Push-up": ["push",
      "Hands under shoulders, body in one straight line from head to heels, glutes tight.",
      "Lower your chest to just above the floor, elbows about 45 degrees from your body, then press up.",
      "Breathe in going down, out as you press. Elevate hands on a step to make it easier.",
      "Chest, shoulders, triceps, and a braced core.",
      "Hips sagging or poking up — keep the straight line."],
    "Dead bug": ["core",
      "Lie on your back, arms pointing at the ceiling, hips and knees bent to 90 degrees.",
      "Slowly lower one arm and the opposite leg towards the floor, then return. Alternate sides.",
      "Exhale as you extend; your lower back stays glued to the floor the whole time.",
      "Deep stomach muscles working to keep your back still.",
      "Arching your back off the floor as the leg lowers — shorten the range instead."],
    "Pallof press": ["core",
      "Stand side-on to a cable or band anchored at chest height, holding it at your chest.",
      "Press your hands straight out in front of you, resisting the pull to rotate, then bring them back.",
      "Exhale as you press; hips and shoulders stay square, facing forwards.",
      "Obliques and core fighting rotation — you should feel pulled sideways but not move.",
      "Letting your torso twist towards the anchor."],
    "Farmer's carry": ["carry",
      "Pick up a heavy weight in each hand, stand tall with shoulders down away from ears.",
      "Walk with short, controlled steps, ribs down, gripping hard for the full time.",
      "Steady breathing behind a braced core; don't hold your breath.",
      "Grip, forearms, shoulders, and trunk all working to keep you tall.",
      "Leaning to one side or shrugging the weights up to your ears."],
    "Copenhagen plank": ["plank",
      "Side plank position with your top leg resting on a bench, bottom leg underneath it.",
      "Lift your hips and squeeze the bottom leg up towards the bench; hold still for the set time.",
      "Steady breathing; start with short holds and a bent top knee to make it easier.",
      "Inner thigh (groin) of the top leg and the side of your trunk.",
      "Letting your hips sag or rotate forwards. Stop if the groin pinches."],

    /* Tendon */
    "Heavy slow calf raise (straight knee)": ["calf",
      "Stand with the balls of your feet on a step edge, heels free, holding a rail for balance. Add weight as it gets easy.",
      "Rise onto your toes over 3 seconds, pause at the top, lower over 3 seconds below step level.",
      "Slow and controlled both ways — no bouncing at the bottom.",
      "Calf muscle and Achilles tendon loading through a full range.",
      "Rushing the tempo. The slow lowering is where the tendon benefit lives."],
    "Heavy slow calf raise (bent knee)": ["calf",
      "Same step set-up, but keep your knees bent about 30 degrees throughout.",
      "Rise onto your toes over 3 seconds, pause, lower over 3 seconds, knees staying bent.",
      "Slow tempo, steady breathing, full range each rep.",
      "Deep calf (soleus) — the marathon muscle that works when your knee is bent.",
      "Straightening the knees as you rise, which shifts work to the upper calf."],
    "Single-leg calf raise": ["calf",
      "Stand on one foot on a step edge, fingertip on a wall for balance.",
      "Rise as high as you can onto your toes, pause, lower slowly below the step. Finish one side, then switch.",
      "About 2 seconds up, 2 seconds down. Add a backpack for load over time.",
      "One calf and Achilles doing all the work; ankle staying steady.",
      "Rolling onto the outside of your foot or bouncing."],
    "Calf raise": ["calf",
      "Stand with the balls of your feet on a step edge or the machine pads set, heels free to drop.",
      "Rise as high as you can onto your toes, pause at the top, then lower slowly below the start.",
      "About 2 seconds up, 1 second pause, 3 seconds down. No bouncing.",
      "Calves and Achilles loading through a full, controlled range.",
      "Short, bouncy half-reps. Full range and slow lowering build the tendon."],
    "Tibialis raise": ["calf",
      "Stand with your back against a wall, heels a step away from it, legs straight.",
      "Lift your toes up towards your shins as high as you can, pause, lower slowly.",
      "Controlled reps with steady breathing; only your ankles move.",
      "Front of the shins burning — that's the tibialis working.",
      "Bending at the hips to help. Keep your body still against the wall."],
    "Spanish squat hold": ["iso",
      "Loop a strong band behind your knees, anchored low in front of you. Feet hip-width.",
      "Sit back into a squat with shins vertical, leaning against the band's support, and hold still.",
      "Steady breathing through the hold; thighs should burn, knees should feel loaded but calm.",
      "Front thighs (quads) and the patellar tendon below the kneecap.",
      "Letting knees travel far forwards or heels lift. Shins stay vertical."],
    "Isometric calf hold (mid-range)": ["calf",
      "Stand on one or two feet on flat ground or a step, near a wall for balance.",
      "Rise halfway onto your toes and hold perfectly still for the set time.",
      "Calm, steady breathing. This hold should feel soothing, not straining.",
      "Calf and Achilles under steady, even load with no movement.",
      "Creeping higher or lower during the hold — pick mid-range and freeze."],
    "Nordic hamstring lower (assisted)": ["hinge",
      "Kneel on padding with ankles anchored under something heavy or held by a partner. Body straight from knees to head.",
      "Lower yourself towards the floor as slowly as you can, hinging only at the knees; catch yourself with your hands and push back up.",
      "Breathe out as you lower. Use a band around your chest for help if needed.",
      "Hamstrings fighting hard to brake your fall.",
      "Bending at the hips, which takes the load off the hamstrings."],
    "Single-leg balance reach": ["balance",
      "Stand on one leg, soft knee, hips level, eyes looking ahead.",
      "Reach the free foot slowly forwards, sideways, and behind you, tapping lightly, without putting weight down.",
      "Slow and controlled, breathing steadily. Barefoot if you can.",
      "Ankle and foot working constantly; glute of the standing leg.",
      "Rushing or letting the standing knee cave inwards."],

    /* Isometrics */
    "Wall sit": ["iso",
      "Back flat against a wall, feet about a step away, hip-width apart.",
      "Slide down until knees are near 90 degrees (or higher if that's too much) and hold still.",
      "Steady breathing; press your whole back into the wall.",
      "Front thighs burning evenly; knees loaded but comfortable.",
      "Hands pressing on thighs to help — keep them off."],
    "Split-squat isometric hold": ["lunge",
      "Split stance, front shin vertical, front heel slightly raised, torso tall.",
      "Lower into the split squat and hold still for the set time. Finish one side, then switch.",
      "Calm breathing through the burn; hold a rail for balance if needed.",
      "Front thigh, glute, and calf all holding together.",
      "Front knee caving in or heel slamming down. Stay tall and still."],
    "Glute bridge hold": ["hinge",
      "Lie on your back, knees bent, feet flat hip-width, arms by your sides.",
      "Drive through your heels to lift your hips until knees, hips, and shoulders form a line; hold.",
      "Breathe steadily, ribs down, squeeze glutes the whole hold.",
      "Glutes doing the lifting; hamstrings assisting.",
      "Arching your lower back to lift higher."],
    "Side plank": ["plank",
      "On your side, elbow under shoulder, feet stacked (or staggered for balance).",
      "Lift your hips until your body is one long straight line; hold. Switch sides each set.",
      "Steady breathing; top hand on hip or reaching up.",
      "Side of the trunk and the hip of the bottom leg.",
      "Hips sagging or rolling forwards. Bend knees to make it easier."],
    "Plank": ["plank",
      "Forearms on the floor, elbows under shoulders, body in one line head to heels.",
      "Hold still, squeezing glutes and quads, gently tucking your tailbone.",
      "Slow breathing behind a braced stomach; stop the set when form breaks.",
      "Whole front of the trunk working; no sag in the lower back.",
      "Hips piking up or sagging down — one straight line."],

    /* Plyometrics */
    "Pogo hops": ["jump",
      "Stand tall, feet hip-width, knees nearly straight, on a forgiving surface.",
      "Bounce lightly on the balls of your feet using mostly your ankles — low, quick, quiet hops.",
      "Relaxed breathing, springy rhythm. Landings should be almost silent.",
      "Calves and Achilles acting like springs; minimal knee bend.",
      "Jumping high or landing loudly with bent knees. Low and stiff wins."],
    "Countermovement jump": ["jump",
      "Stand tall, feet hip-width, arms free.",
      "Dip quickly into a quarter squat, swing your arms, and explode up as high as you can. Land softly and stick it.",
      "Full recovery between reps — every jump is a max effort.",
      "Whole-leg power: glutes, thighs, and calves firing together.",
      "Rushing reps while tired. Quality and landing control come first."],
    "Box jump (low box)": ["jump",
      "Face a low, stable box. Start lower than you think you need.",
      "Dip, swing your arms, jump onto the box landing softly in a quarter squat, stand tall, then step down.",
      "Reset fully between reps. Always step down, never jump down.",
      "Explosive legs on take-off; quiet, controlled landing.",
      "Using a box so high you land in a deep squat. Lower is better."],
    "Bounding": ["sprint",
      "Warm up well; find a flat, open stretch with room to travel.",
      "Run with exaggerated, floaty strides — drive one knee up, spring off the other foot, land and repeat on the other side.",
      "Tall posture, relaxed arms, full recovery between sets.",
      "Powerful push-off and long air time; glutes and calves driving.",
      "Overstriding and landing heavily on your heels. Land under your body."],
    "Lateral hops": ["jump",
      "Stand sideways to an imaginary line, feet hip-width, athletic stance.",
      "Hop side to side over the line, landing on both feet and sticking each landing briefly before the next hop.",
      "Quick but controlled rhythm; knees track over toes on landing.",
      "Outer hips and ankles stabilising each landing.",
      "Knees collapsing inwards on landing. Stick it clean or slow down."],
    "Skipping for height": ["jump",
      "Warm up first; find a flat stretch with headroom.",
      "Skip with a big knee drive and opposite arm swing, springing as high as you can off each ankle.",
      "Rhythmic and bouncy, full recovery between sets.",
      "Calf spring and hip drive, alternating sides.",
      "Turning it into a run. Each skip should gain real height."],

    /* Mobility */
    "90/90 hip switches": ["rotate",
      "Sit on the floor, both knees bent to 90 degrees, feet wider than hips, chest tall.",
      "Rotate both knees from one side to the other like windscreen wipers, keeping your chest facing forwards.",
      "Move slowly, breathing out as you switch. Use hands behind you for support if needed.",
      "Hips rotating in their sockets; a stretch deep in each hip.",
      "Leaning back and letting your chest twist with the knees."],
    "World's greatest stretch": ["stretch",
      "Step into a long lunge, back leg straight, hands either side of your front foot.",
      "Drop your elbow towards the instep, then rotate and reach that arm to the sky, following it with your eyes. Return and switch sides.",
      "Breathe out as you rotate open. Move slowly through each position.",
      "Hip flexor of the back leg, groin, and a big upper-back rotation.",
      "Rushing through it like a warm-up drill. Each position earns a breath."],
    "Couch stretch": ["stretch",
      "Kneel with one shin up against a couch or wall behind you, other foot planted in front.",
      "Squeeze the glute of the kneeling leg and tuck your tailbone until you feel the front of that hip stretch. Hold.",
      "Slow breathing; ease deeper only as the stretch softens.",
      "Hip flexor and quad of the kneeling leg.",
      "Arching your lower back instead of tucking — the tuck creates the stretch."],
    "Ankle rocks (knee to wall)": ["stretch",
      "Face a wall in a split stance, front foot a few centimetres from it.",
      "Drive your front knee forwards to touch the wall, heel glued down, then rock back. Move the foot further away as it gets easy.",
      "Slow rocks, breathing steadily. Finish one side, then switch.",
      "A stretch in the calf and front of the ankle as the knee travels.",
      "Heel lifting or knee caving inwards. Heel down is the whole point."],
    "Thoracic openers": ["rotate",
      "Lie on your side, knees bent and stacked, both arms straight out in front of you, palms together.",
      "Slowly open your top arm across your body like opening a book, following your hand with your eyes, until it reaches towards the floor behind you. Return slowly. Finish one side, then switch.",
      "Breathe out as you open; keep knees stacked and still so the movement comes from your upper back.",
      "A gentle stretch across your chest and mid-back, and your upper back rotating.",
      "Rolling your hips and knees with the arm, or forcing the hand to the floor. Range comes from rotation, not effort."],
    "Deep squat hold": ["squat",
      "Feet a bit wider than hips, toes turned out, hold a doorframe if you need support.",
      "Sit down into your deepest comfortable squat, heels down if you can, elbows gently pushing knees out.",
      "Breathe slowly and shift your weight side to side. Relax into it.",
      "Hips, ankles, and lower back opening up gradually.",
      "Forcing depth with pain. Comfortable depth, held calmly, wins."],
    "Cat–cow": ["rotate",
      "On hands and knees, wrists under shoulders, knees under hips.",
      "Round your back up towards the ceiling (cat), then let it sag gently as you lift your head and tailbone (cow). Move segment by segment.",
      "Breathe out as you round, in as you arch. Slow waves, no forcing.",
      "Your whole spine flexing and extending smoothly.",
      "Only moving your neck and lower back. Think of a wave through the spine."],
    "Leg swings (front/side)": ["balance",
      "Hold a wall or rail for balance, stand tall on one leg.",
      "Swing the free leg forwards and backwards like a pendulum, then across your body side to side. Switch legs.",
      "Relaxed swing that grows gradually; let momentum do the work.",
      "Hip flexors and hamstrings loosening with each swing.",
      "Forcing height or twisting your trunk. Small, relaxed, growing range."],

    /* Sprints */
    "Hill sprints (10s)": ["sprint",
      "Warm up thoroughly, including strides. Choose a steep-ish hill with a safe run-off.",
      "Sprint up for about 10 seconds at maximum intent, then walk down and recover fully (2+ minutes).",
      "Explosive arm drive, tall posture, quick steps. Every rep is fresh.",
      "Maximum power from glutes, hamstrings, and calves — no burn, just speed.",
      "Short recoveries. If you're not fresh, it's not a sprint any more."],
    "Flat sprints (60m)": ["sprint",
      "Warm up thoroughly with strides. Flat, clear ground with room to slow down.",
      "Build up over the first strides, sprint fast but relaxed through 60 metres, then ease off gradually.",
      "Walk back fully between reps. Face and hands stay relaxed at top speed.",
      "Fast, springy, tall running — speed without strain.",
      "Sprinting cold or straining with clenched fists and shoulders."],
    "Fartlek pickups": ["sprint",
      "Start with easy running until fully warm, on a route with landmarks.",
      "Surge to a landmark (lamp post, tree) at a strong pace, then float back to easy until recovered. Repeat.",
      "Play with pace by feel; breathing settles fully between surges.",
      "Waves of effort and recovery — strong but never desperate.",
      "Turning every pickup into a race. Keep the easy parts truly easy."],

    /* Recovery */
    "Easy walk": ["recovery",
      "Comfortable shoes, relaxed pace, ideally somewhere pleasant.",
      "Walk easily enough to breathe through your nose and chat comfortably.",
      "Steady, relaxed breathing. This is blood flow, not training load.",
      "Legs loosening up; general freshness afterwards.",
      "Power-walking it into a workout. Keep it genuinely easy."],
    "Easy bike / swim": ["recovery",
      "Set up comfortably: saddle height so knees stay soft, or goggles and a lane.",
      "Move continuously at Zone 1 — you could breathe through your nose the whole time.",
      "Relaxed rhythm; if breathing gets hard, back off immediately.",
      "Gentle warmth in the legs with zero impact on joints and tendons.",
      "Letting it creep into tempo effort. Recovery pace only."],
    "Cycling": ["recovery",
      "Set the saddle so your knee stays slightly bent at the bottom of the pedal stroke.",
      "Spin easily at a comfortable cadence for the full time — this is recovery, not a workout.",
      "Nasal breathing throughout; you should finish fresher than you started.",
      "Legs flushing with blood flow, breathing calm, no burn.",
      "Turning recovery into intervals. Keep it genuinely easy."],
    "Foam roll / self-massage": ["stretch",
      "Place the roller under a sore muscle group, supporting your weight with arms and the other leg.",
      "Roll slowly along the muscle; pause on tender spots and breathe until they soften.",
      "Slow passes, relaxed breathing. Pressure you can breathe through, not endure.",
      "Tender spots gradually easing; muscles feeling warmer and looser.",
      "Rolling directly on joints or grinding through sharp pain."],
    "Breathing + stretch routine": ["stretch",
      "Lie down or sit comfortably somewhere quiet, lights low if you can.",
      "Breathe slowly through your nose — long exhales — while moving through gentle stretches you enjoy.",
      "Aim for about 5–6 breaths a minute; let each exhale be longer than the inhale.",
      "Whole body downshifting; heart rate and tension dropping.",
      "Forcing stretches. This is recovery, not flexibility training."]
  };

  /* Generic fallback by category, for custom/unknown exercises. */
  var FALLBACK = {
    run: ["run",
      "Warm up with a few minutes of easy walking or jogging first.",
      "Run at the effort the session asks for; walk whenever form or breathing breaks down.",
      "Relaxed, rhythmic breathing and short, light steps.",
      "Effort that matches the session — easy days easy, hard days controlled.",
      "Letting the pace creep beyond the session's intent."],
    strength: ["squat",
      "Set up with a weight you can control for every rep with good form.",
      "Move through a full, comfortable range, lowering slowly and driving up with intent.",
      "Breathe in on the way down, out on the effort.",
      "The target muscles working hard with joints feeling stable.",
      "Sacrificing form for heavier weight."],
    tendon: ["calf",
      "Set up exactly as the exercise name suggests, with support for balance if needed.",
      "Load slowly and controlled — tendons respond to heavy, slow work.",
      "Steady tempo, no bouncing; breathe evenly throughout.",
      "The tendon and its muscle under strong, even load.",
      "Rushing reps or bouncing through the bottom."],
    isometrics: ["iso",
      "Get into the position with joints stacked and body braced.",
      "Hold perfectly still for the set time; shorten the hold if form breaks.",
      "Calm, steady breathing through the whole hold.",
      "Muscles burning steadily while joints feel calm.",
      "Holding your breath or letting position sag."],
    plyometrics: ["jump",
      "Warm up well and use a forgiving, flat surface.",
      "Explode with intent, land softly and quietly, reset fully between reps.",
      "Full recovery between sets; every rep should look springy.",
      "Elastic, springy power through calves and hips.",
      "Continuing while tired and landing loudly. Quality first."],
    mobility: ["stretch",
      "Get into the start position comfortably, using support if needed.",
      "Move slowly into the stretch or rotation and breathe there.",
      "Long exhales as you ease deeper; never force range.",
      "A gentle stretch or opening feeling, never a pinch.",
      "Forcing range through pain."],
    sprints: ["sprint",
      "Warm up thoroughly, including strides, before any fast running.",
      "Run fast but relaxed for the set time, then recover fully.",
      "Walk back and let breathing settle completely between reps.",
      "Speed and spring without strain.",
      "Short recoveries that turn sprints into conditioning."],
    recovery: ["recovery",
      "Keep it genuinely easy — this session restores you.",
      "Move gently and continuously at a conversational effort.",
      "Relaxed nasal breathing throughout.",
      "Fresher afterwards than when you started.",
      "Letting recovery creep into training load."]
  };

  function guideFor(name, category) {
    var g = GUIDES[name] || FALLBACK[category] || FALLBACK.strength;
    return {
      pattern: g[0],
      steps: [g[1], g[2], g[3]],
      feel: g[4],
      avoid: g[5],
      specific: !!GUIDES[name]
    };
  }

  function patternSvg(pattern) {
    return PATTERNS[pattern] || PATTERNS.squat;
  }

  global.IronPulseGuides = {
    PATTERNS: PATTERNS,
    GUIDES: GUIDES,
    FALLBACK: FALLBACK,
    guideFor: guideFor,
    patternSvg: patternSvg
  };
})(typeof window !== "undefined" ? window : globalThis);
