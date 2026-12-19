const paused = new Set()

export const pauseRequest = (id) => paused.add(id)
export const unpauseRequest = (id) => paused.delete(id)
export const togglePaused = (id) => paused.has(id) ? paused.delete(id) : paused.add(id)
export const isPaused = (id) => paused.has(id)
export const getPausedIds = () => [...paused]
