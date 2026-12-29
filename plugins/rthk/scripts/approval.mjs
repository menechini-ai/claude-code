// Validade das aprovações da missão: `until` vencido ou `scope` de outra missão não contam.
const ms = (value) => (value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(String(value)))

/**
 * Aprovações que ainda valem em `now`. Sem `until` ou `scope`, valem como hoje:
 * `scope` precisa bater com o `delegationId` ou o `goal` da missão.
 */
export function validApprovals(mission, now = Date.now()) {
  const list = Array.isArray(mission?.approvals) ? mission.approvals : []
  const at = ms(now)
  return list.filter((a) => {
    if (!a) return false
    if (a.until != null && !(ms(a.until) > at)) return false
    if (a.scope != null && a.scope !== mission?.delegationId && a.scope !== mission?.goal) return false
    return true
  })
}
