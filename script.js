/**
 * AirDraw — script.js
 * Air-drawing app using MediaPipe Hands + HTML5 Canvas
 * Architecture: IIFE module pattern — no global pollution
 *
 * Hand Landmark Indices (MediaPipe):
 *  0  = WRIST
 *  1-4 = THUMB (CMC → TIP)
 *  5-8 = INDEX (MCP → TIP)   ← primary drawing finger
 *  9-12 = MIDDLE (MCP → TIP)
 *  13-16 = RING (MCP → TIP)
 *  17-20 = PINKY (MCP → TIP)
 */

(function AirDrawApp() {
  'use strict';

  // ============================================================
  // 1. DOM REFERENCES
  // ============================================================
  const webcamEl        = document.getElementById('webcam');
  const drawingCanvas   = document.getElementById('drawingCanvas');
  const landmarkCanvas  = document.getElementById('landmarkCanvas');
  const canvasWrapper   = document.getElementById('canvasWrapper');
  const brushPreviewEl  = document.getElementById('brushPreview');
  const camOverlay      = document.getElementById('camOverlay');
  const startBtn        = document.getElementById('startBtn');
  const statusDot       = document.getElementById('statusDot');
  const statusLabel     = document.getElementById('statusLabel');
  const fpsCounter      = document.getElementById('fpsCounter');
  const modeBadge       = document.getElementById('modeBadge');
  const modeIcon        = document.getElementById('modeIcon');
  const modeText        = document.getElementById('modeText');
  const fingerCursor    = document.getElementById('fingerCursor');
  const toast           = document.getElementById('toast');
  const colorGrid       = document.getElementById('colorGrid');
  const customColor     = document.getElementById('customColor');
  const brushSizeSlider = document.getElementById('brushSize');
  const brushSizeVal    = document.getElementById('brushSizeVal');
  const brushOpacity    = document.getElementById('brushOpacity');
  const opacityVal      = document.getElementById('opacityVal');
  const btnDraw         = document.getElementById('btnDraw');
  const btnErase        = document.getElementById('btnErase');
  const btnClear        = document.getElementById('btnClear');
  const toggleLandmarks = document.getElementById('toggleLandmarks');
  const toggleSmooth    = document.getElementById('toggleSmooth');
  const toggleMirror    = document.getElementById('toggleMirror');
  const saveBtn         = document.getElementById('saveBtn');
  const undoBtn         = document.getElementById('undoBtn');
  const redoBtn         = document.getElementById('redoBtn');
  const statStrokes     = document.getElementById('statStrokes');
  const statPoints      = document.getElementById('statPoints');
  const statHands       = document.getElementById('statHands');
  const statConfidence  = document.getElementById('statConfidence');

  const gestureItems    = document.querySelectorAll('.gesture-item');

  // ============================================================
  // 2. APP STATE
  // ============================================================
  const state = {
    // Drawing state
    isDrawing:        false,
    isErasing:        false,
    mode:             'idle',   // 'idle' | 'draw' | 'erase' | 'gesture'

    // Brush settings
    color:            '#00ffcc',
    brushSize:        6,
    opacity:          1.0,

    // Smoothing: previous point buffer
    prevX:            null,
    prevY:            null,
    smoothX:          null,
    smoothY:          null,

    // Undo/Redo stacks (store ImageData snapshots)
    undoStack:        [],
    redoStack:        [],
    maxUndo:          30,

    // Stats
    strokeCount:      0,
    pointCount:       0,

    // Gesture debounce
    gestureFrame:     0,
    lastGestureFingerCount: -1,
    gestureLockFrames:  20,  // frames to lock gesture to avoid rapid switching

    // FPS tracking
    lastFrameTime:    0,
    fpsSmoothed:      0,
    frameCount:       0,

    // Mirror mode
    mirrorMode:       true,

    // Two-finger color cycling
    colorIndex:       0,

    // Three-finger brush step
    brushStep:        3,
    lastBrushGesture: 0,
  };

  // Preset color palette
  const COLOR_PALETTE = [
    '#00ffcc', '#7b61ff', '#ff4d6d', '#ffd166', '#ff9f43',
    '#4ecdc4', '#ffffff', '#a8dadc', '#e63946', '#06d6a0',
    '#118ab2', '#fd7f20', '#ff006e', '#8338ec', '#3a86ff',
  ];

  // Canvas contexts
  const drawCtx     = drawingCanvas.getContext('2d');
  const landmarkCtx = landmarkCanvas.getContext('2d');
  const previewCtx  = brushPreviewEl.getContext('2d');

  // ============================================================
  // 3. INITIALIZATION
  // ============================================================

  function init() {
    buildColorGrid();
    updateBrushPreview();
    attachUIListeners();
    // Don't start camera until user clicks
  }

  // ============================================================
  // 4. COLOR GRID
  // ============================================================

  function buildColorGrid() {
    colorGrid.innerHTML = '';
    COLOR_PALETTE.forEach((hex, i) => {
      const swatch = document.createElement('div');
      swatch.className = 'color-swatch' + (i === 0 ? ' active' : '');
      swatch.style.background = hex;
      swatch.title = hex;
      swatch.dataset.color = hex;
      swatch.addEventListener('click', () => {
        setColor(hex);
        document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
        swatch.classList.add('active');
        state.colorIndex = i;
      });
      colorGrid.appendChild(swatch);
    });
  }

  function setColor(hex) {
    state.color = hex;
    customColor.value = hex;
    updateBrushPreview();
  }

  // ============================================================
  // 5. BRUSH PREVIEW
  // ============================================================

  function updateBrushPreview() {
    previewCtx.clearRect(0, 0, 80, 80);
    previewCtx.beginPath();
    previewCtx.arc(40, 40, state.brushSize / 2, 0, Math.PI * 2);
    previewCtx.fillStyle = state.color;
    previewCtx.globalAlpha = state.opacity;
    previewCtx.fill();
    previewCtx.globalAlpha = 1;
  }

  // ============================================================
  // 6. UI EVENT LISTENERS
  // ============================================================

  function attachUIListeners() {
    startBtn.addEventListener('click', startCamera);

    // Brush size
    brushSizeSlider.addEventListener('input', () => {
      state.brushSize = parseInt(brushSizeSlider.value);
      brushSizeVal.textContent = state.brushSize + 'px';
      updateBrushPreview();
    });

    // Opacity
    brushOpacity.addEventListener('input', () => {
      state.opacity = parseInt(brushOpacity.value) / 100;
      opacityVal.textContent = brushOpacity.value + '%';
      updateBrushPreview();
    });

    // Custom color picker
    customColor.addEventListener('input', () => {
      setColor(customColor.value);
      document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
    });

    // Tool buttons
    btnDraw.addEventListener('click', () => {
      state.isErasing = false;
      setToolActive(btnDraw);
      showToast('DRAW MODE');
    });

    btnErase.addEventListener('click', () => {
      state.isErasing = true;
      setToolActive(btnErase);
      showToast('ERASE MODE');
    });

    btnClear.addEventListener('click', clearCanvas);

    // Toggles
    toggleMirror.addEventListener('change', () => {
      state.mirrorMode = toggleMirror.checked;
      canvasWrapper.classList.toggle('mirrored', state.mirrorMode);
    });

    // Save
    saveBtn.addEventListener('click', saveDrawing);

    // Undo/Redo
    undoBtn.addEventListener('click', undoDraw);
    redoBtn.addEventListener('click', redoDraw);

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
      if (e.ctrlKey && e.key === 'z') undoDraw();
      if (e.ctrlKey && e.key === 'y') redoDraw();
      if (e.key === 'c' && !e.ctrlKey) clearCanvas();
      if (e.key === 'e') { state.isErasing = !state.isErasing; setToolActive(state.isErasing ? btnErase : btnDraw); }
    });

    // Apply initial mirror state
    canvasWrapper.classList.toggle('mirrored', state.mirrorMode);
  }

  function setToolActive(btn) {
    [btnDraw, btnErase].forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  }

  // ============================================================
  // 7. CAMERA SETUP
  // ============================================================

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false
      });

      webcamEl.srcObject = stream;

      webcamEl.onloadedmetadata = () => {
        const W = webcamEl.videoWidth  || 640;
        const H = webcamEl.videoHeight || 480;

        // Resize canvases to match video
        [drawingCanvas, landmarkCanvas].forEach(c => {
          c.width  = W;
          c.height = H;
        });
        canvasWrapper.style.width  = W + 'px';
        canvasWrapper.style.height = H + 'px';

        // Hide overlay
        camOverlay.classList.add('hidden');

        // Boot MediaPipe
        initMediaPipe();
        showToast('CAMERA READY — SHOW YOUR HAND!');
      };
    } catch (err) {
      console.error('Camera error:', err);
      showToast('CAMERA ACCESS DENIED');
    }
  }

  // ============================================================
  // 8. MEDIAPIPE HANDS SETUP
  // ============================================================

  function initMediaPipe() {
    const hands = new Hands({
      locateFile: file =>
        `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });

    hands.setOptions({
      maxNumHands:         1,          // single-hand mode (change to 2 for multi-hand)
      modelComplexity:     1,          // 0=lite, 1=full — higher accuracy
      minDetectionConfidence:  0.75,
      minTrackingConfidence:   0.65,
    });

    // Called each frame with results
    hands.onResults(onHandResults);

    // MediaPipe Camera utility — loops requestAnimationFrame over the video
    const camera = new Camera(webcamEl, {
      onFrame: async () => {
        await hands.send({ image: webcamEl });
      },
      width:  640,
      height: 480,
    });

    camera.start();
  }

  // ============================================================
  // 9. PER-FRAME HAND RESULTS HANDLER
  // ============================================================

  function onHandResults(results) {
    // FPS calculation
    const now = performance.now();
    const delta = now - state.lastFrameTime;
    state.lastFrameTime = now;
    state.fpsSmoothed = state.fpsSmoothed * 0.9 + (1000 / delta) * 0.1;
    state.frameCount++;
    if (state.frameCount % 10 === 0) {
      fpsCounter.textContent = Math.round(state.fpsSmoothed) + ' FPS';
    }

    // Clear landmark layer every frame
    landmarkCtx.clearRect(0, 0, landmarkCanvas.width, landmarkCanvas.height);

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      // No hands visible — stop drawing
      handleNoHand();
      statHands.textContent = '0';
      statConfidence.textContent = '0%';
      return;
    }

    // Update stats
    statHands.textContent = results.multiHandLandmarks.length;
    const conf = results.multiHandedness?.[0]?.score ?? 0;
    statConfidence.textContent = Math.round(conf * 100) + '%';

    // Process first detected hand
    const landmarks = results.multiHandLandmarks[0];

    // Draw landmarks if toggle is on
    if (toggleLandmarks.checked) {
      drawLandmarks(landmarks);
    }

    // Detect gesture and act on it
    processGesture(landmarks);
  }

  // ============================================================
  // 10. GESTURE DETECTION
  // ============================================================

  /**
   * Counts how many fingers are extended (raised up).
   *
   * Strategy:
   *  - For THUMB: compare tip (4) X vs MCP (2) X (sideways comparison)
   *  - For each other finger: compare tip Y vs PIP Y
   *    If tip.y < pip.y (higher on screen), finger is extended.
   *
   * @param {Array} lm - Array of 21 landmark objects {x, y, z}
   * @returns {Object} { count, indexUp, middleUp, ringUp, pinkyUp, thumbOut }
   */
  function detectFingers(lm) {
    const W = drawingCanvas.width;
    const H = drawingCanvas.height;

    // Helper: convert normalized (0-1) to pixel
    const px = (l) => ({ x: l.x * W, y: l.y * H });

    // Landmark pixel positions
    const wrist  = px(lm[0]);
    const thumbTip = px(lm[4]);
    const thumbMcp = px(lm[2]);
    const indexTip = px(lm[8]);
    const indexPip = px(lm[6]);
    const middleTip= px(lm[12]);
    const middlePip= px(lm[10]);
    const ringTip  = px(lm[16]);
    const ringPip  = px(lm[14]);
    const pinkyTip = px(lm[20]);
    const pinkyPip = px(lm[18]);

    // Thumb: extended if tip is far left (right hand) or right (left hand)
    // Simple: absolute distance check from wrist
    const thumbOut = Math.abs(thumbTip.x - wrist.x) > 40;

    // Finger up = tip is above PIP (smaller Y = higher on screen)
    const indexUp  = indexTip.y  < indexPip.y  - 10;
    const middleUp = middleTip.y < middlePip.y - 10;
    const ringUp   = ringTip.y   < ringPip.y   - 10;
    const pinkyUp  = pinkyTip.y  < pinkyPip.y  - 10;

    const count = (indexUp ? 1 : 0) + (middleUp ? 1 : 0) +
                  (ringUp ? 1 : 0)  + (pinkyUp ? 1 : 0);

    return { count, indexUp, middleUp, ringUp, pinkyUp, thumbOut, indexTip };
  }

  /**
   * Main gesture router.
   * Maps finger counts → actions.
   *
   * 0 fingers (fist)   → ERASE
   * 1 finger (index)   → DRAW
   * 2 fingers          → Cycle color
   * 3 fingers          → Increase brush size
   * 4+ fingers (open)  → IDLE / pause
   */
  function processGesture(lm) {
    const { count, indexUp, indexTip } = detectFingers(lm);
    const W = drawingCanvas.width;
    const H = drawingCanvas.height;

    // Pixel position of index finger tip
    const tipX = indexTip.x;
    const tipY = indexTip.y;

    // Update finger cursor position (compensate for mirror)
    const cursorX = state.mirrorMode ? (W - tipX) : tipX;
    const cursorY = tipY;
    const pctX = (cursorX / W) * canvasWrapper.offsetWidth;
    const pctY = (cursorY / H) * canvasWrapper.offsetHeight;
    fingerCursor.style.left = pctX + 'px';
    fingerCursor.style.top  = pctY + 'px';
    fingerCursor.classList.add('visible');

    // ---- GESTURE: FIST (0 fingers) → ERASE ----
    if (count === 0) {
      fingerCursor.className = 'finger-cursor visible erasing';
      updateMode('erase');
      // Draw eraser circle on finger
      drawCtx.save();
      drawCtx.globalCompositeOperation = 'destination-out';
      drawCtx.beginPath();
      drawCtx.arc(tipX, tipY, state.brushSize * 2.5, 0, Math.PI * 2);
      drawCtx.fill();
      drawCtx.restore();
      return;
    }

    // ---- GESTURE: 1 FINGER (index only) → DRAW ----
    if (count === 1 && indexUp) {
      fingerCursor.className = 'finger-cursor visible drawing';
      updateMode('draw');
      handleDrawPoint(tipX, tipY);
      return;
    }

    // ---- GESTURE: 2 FINGERS (index + middle) → CYCLE COLOR ----
    if (count === 2) {
      fingerCursor.className = 'finger-cursor visible';
      if (state.gestureFrame <= 0) {
        state.colorIndex = (state.colorIndex + 1) % COLOR_PALETTE.length;
        setColor(COLOR_PALETTE[state.colorIndex]);
        // Update active swatch in UI
        const swatches = document.querySelectorAll('.color-swatch');
        swatches.forEach(s => s.classList.remove('active'));
        if (swatches[state.colorIndex]) swatches[state.colorIndex].classList.add('active');
        showToast('COLOR: ' + COLOR_PALETTE[state.colorIndex]);
        state.gestureFrame = state.gestureLockFrames;
        highlightGesture(1); // highlight 2-finger gesture item
      }
      state.gestureFrame--;
      stopDrawing();
      updateMode('gesture');
      return;
    }

    // ---- GESTURE: 3 FINGERS → INCREASE BRUSH ----
    if (count === 3) {
      fingerCursor.className = 'finger-cursor visible';
      if (state.gestureFrame <= 0) {
        state.brushSize = Math.min(40, state.brushSize + state.brushStep);
        brushSizeSlider.value = state.brushSize;
        brushSizeVal.textContent = state.brushSize + 'px';
        updateBrushPreview();
        showToast('BRUSH: ' + state.brushSize + 'px');
        state.gestureFrame = state.gestureLockFrames;
        highlightGesture(2); // highlight 3-finger gesture item
      }
      state.gestureFrame--;
      stopDrawing();
      updateMode('gesture');
      return;
    }

    // ---- GESTURE: 4+ FINGERS → PAUSE/IDLE ----
    fingerCursor.className = 'finger-cursor visible';
    stopDrawing();
    updateMode('idle');
    if (state.gestureFrame > 0) state.gestureFrame--;
  }

  // ============================================================
  // 11. DRAWING ENGINE
  // ============================================================

  /**
   * Draw a point/stroke from the index finger tip.
   * Uses Bezier smoothing to create fluid lines.
   *
   * @param {number} rawX - Raw pixel X from MediaPipe
   * @param {number} rawY - Raw pixel Y from MediaPipe
   */
  function handleDrawPoint(rawX, rawY) {
    if (state.isErasing) {
      // If manual eraser mode selected, route to erase
      drawCtx.save();
      drawCtx.globalCompositeOperation = 'destination-out';
      drawCtx.beginPath();
      drawCtx.arc(rawX, rawY, state.brushSize * 2, 0, Math.PI * 2);
      drawCtx.fill();
      drawCtx.restore();
      state.prevX = rawX;
      state.prevY = rawY;
      return;
    }

    // --- SMOOTHING ---
    // Exponential moving average to reduce jitter
    if (toggleSmooth.checked) {
      const alpha = 0.45; // smoothing factor (lower = smoother but laggier)
      state.smoothX = state.smoothX === null ? rawX : state.smoothX * (1 - alpha) + rawX * alpha;
      state.smoothY = state.smoothY === null ? rawY : state.smoothY * (1 - alpha) + rawY * alpha;
    } else {
      state.smoothX = rawX;
      state.smoothY = rawY;
    }

    const x = state.smoothX;
    const y = state.smoothY;

    // First point of stroke — just move, don't draw a line
    if (state.prevX === null) {
      // Save canvas state for undo before new stroke
      pushUndo();
      state.prevX = x;
      state.prevY = y;
      state.strokeCount++;
      statStrokes.textContent = state.strokeCount;
      return;
    }

    // Draw with quadratic Bezier for smooth curves
    drawCtx.save();
    drawCtx.globalCompositeOperation = 'source-over';
    drawCtx.globalAlpha = state.opacity;
    drawCtx.strokeStyle = state.color;
    drawCtx.lineWidth   = state.brushSize;
    drawCtx.lineCap     = 'round';
    drawCtx.lineJoin    = 'round';

    drawCtx.beginPath();

    if (toggleSmooth.checked && state.prevX !== null) {
      // Midpoint Bezier: draws curve through midpoints for silky lines
      const midX = (state.prevX + x) / 2;
      const midY = (state.prevY + y) / 2;
      drawCtx.moveTo(state.prevX, state.prevY);
      drawCtx.quadraticCurveTo(state.prevX, state.prevY, midX, midY);
    } else {
      drawCtx.moveTo(state.prevX, state.prevY);
      drawCtx.lineTo(x, y);
    }

    drawCtx.stroke();
    drawCtx.restore();

    state.prevX = x;
    state.prevY = y;
    state.isDrawing = true;

    state.pointCount++;
    statPoints.textContent = state.pointCount;
  }

  function stopDrawing() {
    if (state.isDrawing) {
      state.isDrawing = false;
    }
    state.prevX   = null;
    state.prevY   = null;
    state.smoothX = null;
    state.smoothY = null;
  }

  function handleNoHand() {
    stopDrawing();
    fingerCursor.classList.remove('visible');
    updateMode('idle');
  }

  // ============================================================
  // 12. LANDMARK RENDERING
  // ============================================================

  /**
   * Renders the 21 hand landmarks on the landmarkCanvas.
   * Color-coded by finger for visual clarity.
   */
  function drawLandmarks(lm) {
    const W = landmarkCanvas.width;
    const H = landmarkCanvas.height;

    // Landmark groups with colors
    const groups = [
      { indices: [0],              color: '#ffffff', r: 5 },  // wrist
      { indices: [1,2,3,4],        color: '#ff6b6b', r: 3 },  // thumb
      { indices: [5,6,7,8],        color: '#00ffcc', r: 3 },  // index
      { indices: [9,10,11,12],     color: '#7b61ff', r: 3 },  // middle
      { indices: [13,14,15,16],    color: '#ffd166', r: 3 },  // ring
      { indices: [17,18,19,20],    color: '#ff9f43', r: 3 },  // pinky
    ];

    // Connection lines (palm skeleton)
    const connections = [
      [0,1],[1,2],[2,3],[3,4],       // thumb
      [0,5],[5,6],[6,7],[7,8],       // index
      [5,9],[9,10],[10,11],[11,12],  // middle
      [9,13],[13,14],[14,15],[15,16],// ring
      [13,17],[17,18],[18,19],[19,20],// pinky
      [0,17],[0,5],[5,9],[9,13],     // palm
    ];

    landmarkCtx.save();
    landmarkCtx.globalAlpha = 0.6;

    // Draw connections
    landmarkCtx.strokeStyle = 'rgba(255,255,255,0.25)';
    landmarkCtx.lineWidth   = 1.5;
    connections.forEach(([a, b]) => {
      const pa = lm[a], pb = lm[b];
      landmarkCtx.beginPath();
      landmarkCtx.moveTo(pa.x * W, pa.y * H);
      landmarkCtx.lineTo(pb.x * W, pb.y * H);
      landmarkCtx.stroke();
    });

    // Draw landmark dots
    groups.forEach(({ indices, color, r }) => {
      landmarkCtx.fillStyle = color;
      indices.forEach(i => {
        const p = lm[i];
        landmarkCtx.beginPath();
        landmarkCtx.arc(p.x * W, p.y * H, r, 0, Math.PI * 2);
        landmarkCtx.fill();
      });
    });

    landmarkCtx.restore();
  }

  // ============================================================
  // 13. MODE DISPLAY
  // ============================================================

  const MODES = {
    idle:    { icon: '✦', label: 'IDLE',    cls: 'idle'    },
    draw:    { icon: '✏️', label: 'DRAWING', cls: 'draw'    },
    erase:   { icon: '🧹', label: 'ERASING', cls: 'erase'   },
    gesture: { icon: '✌️', label: 'GESTURE', cls: 'gesture' },
  };

  function updateMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;

    const m = MODES[mode] || MODES.idle;
    modeIcon.textContent = m.icon;
    modeText.textContent = m.label;
    modeBadge.className = 'mode-badge ' + m.cls;

    statusLabel.textContent = m.label;
    statusDot.className = 'status-dot ' + (
      mode === 'draw'    ? 'drawing' :
      mode === 'erase'   ? 'erasing' :
      mode === 'gesture' ? 'gesture' :
      mode === 'idle' && state.lastFrameTime > 0 ? 'active' : ''
    );
  }

  // ============================================================
  // 14. UNDO / REDO
  // ============================================================

  function pushUndo() {
    const snapshot = drawCtx.getImageData(0, 0, drawingCanvas.width, drawingCanvas.height);
    state.undoStack.push(snapshot);
    // Limit stack size
    if (state.undoStack.length > state.maxUndo) state.undoStack.shift();
    // New action clears redo stack
    state.redoStack = [];
  }

  function undoDraw() {
    if (state.undoStack.length === 0) { showToast('NOTHING TO UNDO'); return; }
    // Save current state for redo
    const current = drawCtx.getImageData(0, 0, drawingCanvas.width, drawingCanvas.height);
    state.redoStack.push(current);
    // Restore previous state
    const prev = state.undoStack.pop();
    drawCtx.putImageData(prev, 0, 0);
    showToast('UNDO');
  }

  function redoDraw() {
    if (state.redoStack.length === 0) { showToast('NOTHING TO REDO'); return; }
    const current = drawCtx.getImageData(0, 0, drawingCanvas.width, drawingCanvas.height);
    state.undoStack.push(current);
    const next = state.redoStack.pop();
    drawCtx.putImageData(next, 0, 0);
    showToast('REDO');
  }

  // ============================================================
  // 15. CANVAS UTILITIES
  // ============================================================

  function clearCanvas() {
    pushUndo();
    drawCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
    showToast('CANVAS CLEARED');
  }

  function saveDrawing() {
    // Merge video frame + drawing for composite save
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width  = drawingCanvas.width;
    tempCanvas.height = drawingCanvas.height;
    const tempCtx = tempCanvas.getContext('2d');

    // Optional: dark background
    tempCtx.fillStyle = '#080b10';
    tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

    // Drawing layer
    tempCtx.drawImage(drawingCanvas, 0, 0);

    const link = document.createElement('a');
    link.download = 'airdraw-' + Date.now() + '.png';
    link.href = tempCanvas.toDataURL('image/png');
    link.click();
    showToast('SAVED!');
  }

  // ============================================================
  // 16. GESTURE HIGHLIGHT (right panel)
  // ============================================================

  function highlightGesture(idx) {
    gestureItems.forEach((el, i) => {
      el.classList.toggle('active', i === idx);
    });
    // Remove highlight after short delay
    setTimeout(() => gestureItems.forEach(el => el.classList.remove('active')), 1200);
  }

  // ============================================================
  // 17. TOAST NOTIFICATIONS
  // ============================================================

  let toastTimeout = null;

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.remove('show'), 2000);
  }

  // ============================================================
  // 18. START
  // ============================================================

  init();

})(); // end IIFE