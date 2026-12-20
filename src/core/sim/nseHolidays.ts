// NSE equity-segment trading holidays on weekdays (weekends are always closed).
// Sources, checked 20 Dec 2026:
//   2021  NSE circular NSE/CMTR/46623 (11 Dec 2020)
//   2022  NSE circular NSE/CMTR/50560 (10 Dec 2021)
//   2023  NSE 2023 list (15 days); Bakri Id moved from 28 to 29 Jun 2023 by NSE/CMTR/57285 (27 Jun 2023)
//   2024  NSE 2024 list plus the added closures: 22 Jan (special holiday), 20 May (Lok Sabha election),
//         20 Nov (Maharashtra assembly election, NSE/CD/65059)
//   2025  NSE circular NSE/CMTR/65587 (13 Dec 2024)
//   2026  NSE circular FAOP71777 plus 15 Jan 2026 (Maharashtra municipal elections, added 12 Jan 2026)
//   2027  NSE has not published the 2027 list yet: only days that are certain or were in v2 (provisional)
// Diwali Laxmi Pujan days are listed when they fall on a weekday: only the short Muhurat session trades then,
// which the simulator does not model.
const LIST: Record<number, string[]> = {
  2021: ['01-26', '03-11', '03-29', '04-02', '04-14', '04-21', '05-13', '07-21', '08-19', '09-10', '10-15', '11-04', '11-05', '11-19'],
  2022: ['01-26', '03-01', '03-18', '04-14', '04-15', '05-03', '08-09', '08-15', '08-31', '10-05', '10-24', '10-26', '11-08'],
  2023: ['01-26', '03-07', '03-30', '04-04', '04-07', '04-14', '05-01', '06-29', '08-15', '09-19', '10-02', '10-24', '11-14', '11-27', '12-25'],
  2024: ['01-22', '01-26', '03-08', '03-25', '03-29', '04-11', '04-17', '05-01', '05-20', '06-17', '07-17', '08-15', '10-02', '11-01', '11-15', '11-20', '12-25'],
  2025: ['02-26', '03-14', '03-31', '04-10', '04-14', '04-18', '05-01', '08-15', '08-27', '10-02', '10-21', '10-22', '11-05', '12-25'],
  2026: ['01-15', '01-26', '03-03', '03-26', '03-31', '04-03', '04-14', '05-01', '05-28', '06-26', '09-14', '10-02', '10-20', '11-10', '11-24', '12-25'],
  2027: ['01-26', '03-04', '03-26']   // provisional
};

export const NSE_HOLIDAYS: ReadonlySet<string> = new Set(
  Object.entries(LIST).flatMap(([y, days]) => days.map(d => `${y}-${d}`))
);
/** First year the list covers; older dates only skip weekends. */
export const NSE_HOLIDAYS_FROM = 2021;
