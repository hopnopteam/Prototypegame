On a quiet machine the same checks failed again (`audio-quiet.log`), so it is not load. Measured cause: with the game
drawing through the software GPU each frame takes 300–600 ms, and the audit's timers wait on frames: its 30 coin calls
"10 ms apart" took 11.6 s and its 400 ms pause took 0.74 s, longer than the 0.52 s purchase chime it is meant to land
inside. Read from the code, the engine's rules for both are correct (a coin within 0.05 s of the last is skipped; a
reward is dropped while its own copy rings). B13 is a test artefact here; one run on a GPU machine or a phone closes it.
