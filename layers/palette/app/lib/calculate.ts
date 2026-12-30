/**
 * What a sum typed in the palette comes to: `+ - * / % ^`, brackets, decimals and a minus sign (`12 × (4 + 3)`), read by
 * hand: a query is never run as code. `undefined` until it has an operator and is finished, and for what has no value.
 */
export function calculate(text: string): number | undefined {
    // The length keeps the brackets from nesting too deep to read; a date (a daily note's name) isn't a sum.
    if (text.length > 200 || /^\s*\d{4}-\d{1,2}(-\d{0,2})?\s*$/.test(text)) return
    const tokens = text.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').match(/\d+(?:\.\d*)?|\.\d+|\S/g) ?? []
    let at = 0, operators = 0
    const takes = (signs: string) => {
        const sign = tokens[at]
        if (!sign || !signs.includes(sign)) return
        at++
        return sign
    }
    // What can't be read is NaN, which makes the whole sum NaN.
    const series = (signs: string, part: () => number, apply: (sign: string, a: number, b: number) => number) => () => {
        let value = part()
        for (let sign = takes(signs); sign; sign = takes(signs)) {
            operators++
            value = apply(sign, value, part())
        }
        return value
    }
    const value = (): number => {
        if (takes('(')) {
            const inside = sum()
            return takes(')') ? inside : NaN
        }
        return /^[\d.]+$/.test(tokens[at] ?? '') ? Number(tokens[at++]) : NaN
    }
    // `^` binds tighter than the minus before it (-2^2 is -4), and to the right (2^3^2 is 2^9).
    const power = (): number => {
        if (takes('-')) return -power()
        const base = value()
        if (!takes('^')) return base
        operators++
        return base ** power()
    }
    const product = series('*/%', power, (sign, a, b) => sign === '*' ? a * b : sign === '/' ? a / b : a % b)
    const sum = series('+-', product, (sign, a, b) => sign === '+' ? a + b : a - b)
    const result = sum()
    if (at < tokens.length || !operators || !Number.isFinite(result)) return
    // 0.1 + 0.2 is 0.3 here, not 0.30000000000000004.
    return Number.isInteger(result) ? result : Number(result.toPrecision(15))
}
