Headless browsers report no safe-area insets, so the game's own safe-area values were set to an iPhone's (47 px top,
34 px bottom) at 390×844 and every visible HUD box was checked against those bands in the opening, mid-game and on the
Riviera, in play and with a sheet open (`docs/audit/part4/notch.log`, screenshots `notch-*.jpg`). In play the top row
starts below the notch and the bottom strip ends above the home bar; the only boxes reported in the bands were icons
parked off screen or in flight (not visible) and the rows inside a sheet's scrolling list, which the sheet clips. Fine
(observed). A real notch on a real phone was not tested.
