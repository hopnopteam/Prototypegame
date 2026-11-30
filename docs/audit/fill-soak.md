- **Memory over time (measured: the soak, 30 game minutes on the autopilot, a sample every 2 minutes;
  `docs/audit/part4/soak.log`):** no leak. Once the train had five carriages (from minute 14), page memory moved between
  246 and 313 MB with no upward trend, and geometries (252–280), textures (43–47), shader programs (55) and page
  elements (240–300) stayed flat. Draw calls 38–71. **The soak still fails, on its budgets:** memory is over budget from
  the first sample (168 MB with one carriage against 89; the session 32 soak started at 52 MB), so the base has grown
  about threefold since then (estimated: the models, textures and character work of sessions 49–69); triangles went over
  250k in 4 of 16 samples (up to 331k); one simulation sample took 4.2 ms a frame (budget 3), during the opening.
