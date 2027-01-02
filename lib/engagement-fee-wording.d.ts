export type FeeKey = 'sentence' | 'monthly' | 'bookkeeping' | 'consulting' | 'payroll' | 'salesTax' |
  'retainer' | 'software' | 'cleanup' | 'setup' | 'oneTime' | 'annual' | 'adHoc'
export type FeeWording = Record<FeeKey, string>
export const feeFields: readonly [FeeKey, string, string][]
export const defaultFeeWording: FeeWording
export const feeLineLimit: number
export function feeLineProblem(key: FeeKey, line: string): string
export function cleanFeeWording(value: unknown): FeeWording | null
export function recurringSentence(wording: FeeWording | undefined, fee: string): string
export function itemizedFees(wording: FeeWording, data: Record<Exclude<FeeKey, 'sentence' | 'oneTime' | 'annual'>, string> &
  Record<'oneTime' | 'annual', {service: string; amount: string}[]>): string
