export type ReadingKind = 'allowance' | 'balance';

export interface ReadingBase {
  readonly provider: string;
  readonly window: string;
  readonly label: string;
  readonly at: Date;
}

export interface AllowanceReading extends ReadingBase {
  readonly kind: 'allowance';
  readonly limit: number;
  readonly used: number;
  readonly resetsAt: Date;
}

export interface BalanceReading extends ReadingBase {
  readonly kind: 'balance';
  readonly balance: number;
  readonly topUp: number;
  readonly resetsAt?: Date | null;
}

export type Reading = AllowanceReading | BalanceReading;

export interface Gauge {
  readonly id: string;
  readonly provider: string;
  readonly window: string;
  readonly label: string;
  readonly kind: ReadingKind;
  readonly capacity: number;
  readonly remaining: number;
  readonly resetsAt: Date | null;
  readonly burnRate: number;
  readonly projection: Date | null;
  readonly warning: boolean;
  readonly at: Date;
}
