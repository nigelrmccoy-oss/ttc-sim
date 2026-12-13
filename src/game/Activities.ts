/** Activity: a scheduled run with scoring, cameras, signals, and switching. */
export interface Activity {
  id: string;
  name: string;
  description: string;
  routeId: string;
  startStation: string;
  endStation: string;
  startTime: string; // HH:MM format
  endTime: string;   // HH:MM format
  scheduledStops: ScheduledStop[];
  scoreMultiplier: number;
  difficulty: 'easy' | 'medium' | 'hard';
}

/** Scheduled stop with dwell time and optional platform constraints. */
export interface ScheduledStop {
  stationId: string;
  arriveTime: string; // HH:MM format
  departTime: string; // HH:MM format
  dwellMinutes: number;
  platform?: string | null;
  isTerminus: boolean;
}

/** Three timetabled runs for Toronto subway lines. */
export const ACTIVITIES: Activity[] = [
  {
    id: 'line1-am-rush',
    name: 'Line 1 Yonge-University AM Rush',
    description: 'Operate a train from Finch to Union during morning peak (ESTIMATE schedule)',
    routeId: 'line1-yonge-university',
    startStation: 'Finch',
    endStation: 'Union',
    startTime: '06:30',
    endTime: '07:45',
    scheduledStops: [
      { stationId: 'Finch', arriveTime: '06:30', departTime: '06:32', dwellMinutes: 2, isTerminus: true },
      { stationId: 'North York Centre', arriveTime: '06:35', departTime: '06:37', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Sheppard-Yonge', arriveTime: '06:40', departTime: '06:42', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Yonge-Park', arriveTime: '06:45', departTime: '06:47', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Lawrence', arriveTime: '06:50', departTime: '06:52', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Eglinton', arriveTime: '06:55', departTime: '06:57', dwellMinutes: 2, isTerminus: false },
      { stationId: 'St Clair', arriveTime: '07:00', departTime: '07:02', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Dundas', arriveTime: '07:05', departTime: '07:07', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Wellesley', arriveTime: '07:10', departTime: '07:12', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Bloor-Yonge', arriveTime: '07:15', departTime: '07:17', dwellMinutes: 3, isTerminus: false },
      { stationId: 'Union', arriveTime: '07:20', departTime: '07:20', dwellMinutes: 0, isTerminus: true }
    ],
    scoreMultiplier: 1.2,
    difficulty: 'medium'
  },
  {
    id: 'line2-evening',
    name: 'Line 2 Bloor-Danforth Evening Service',
    description: 'Operate a train from Kipling to Kennedy during evening off-peak (ESTIMATE schedule)',
    routeId: 'line2-bloor-danforth',
    startStation: 'Kipling',
    endStation: 'Kennedy',
    startTime: '18:30',
    endTime: '19:45',
    scheduledStops: [
      { stationId: 'Kipling', arriveTime: '18:30', departTime: '18:32', dwellMinutes: 2, isTerminus: true },
      { stationId: 'Islington', arriveTime: '18:35', departTime: '18:37', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Royal York', arriveTime: '18:40', departTime: '18:42', dwellMinutes: 2, isTerminus: false },
      { stationId: 'High Park', arriveTime: '18:45', departTime: '18:47', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Keelesdale', arriveTime: '18:50', departTime: '18:52', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Dundas West', arriveTime: '18:55', departTime: '18:57', dwellMinutes: 3, isTerminus: false },
      { stationId: 'Lansdowne', arriveTime: '19:00', departTime: '19:02', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Dufferin', arriveTime: '19:05', departTime: '19:07', dwellMinutes: 2, isTerminus: false },
      { stationId: 'St George', arriveTime: '19:10', departTime: '19:12', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Bay', arriveTime: '19:15', departTime: '19:17', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Spadina', arriveTime: '19:20', departTime: '19:22', dwellMinutes: 2, isTerminus: false },
      { stationId: 'St Clair East', arriveTime: '19:25', departTime: '19:27', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Eglinton East', arriveTime: '19:30', departTime: '19:32', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Woodbine', arriveTime: '19:35', departTime: '19:37', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Main Street', arriveTime: '19:40', departTime: '19:42', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Victoria Park', arriveTime: '19:45', departTime: '19:45', dwellMinutes: 0, isTerminus: true }
    ],
    scoreMultiplier: 1.0,
    difficulty: 'easy'
  },
  {
    id: 'line1-late-night',
    name: 'Line 1 Yonge-University Late Night',
    description: 'Operate a train from Vaughan to Kennedy via Bloor-Danforth (ESTIMATE schedule)',
    routeId: 'line1-yonge-university-extended',
    startStation: 'Vaughan Metropolitan Centre',
    endStation: 'Kennedy',
    startTime: '00:30',
    endTime: '02:00',
    scheduledStops: [
      { stationId: 'Vaughan Metropolitan Centre', arriveTime: '00:30', departTime: '00:32', dwellMinutes: 2, isTerminus: true },
      { stationId: 'Vaughan Corporate Centre', arriveTime: '00:35', departTime: '00:37', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Highway 407', arriveTime: '00:40', departTime: '00:42', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Pioneer Village', arriveTime: '00:45', departTime: '00:47', dwellMinutes: 2, isTerminus: false },
      { stationId: 'York University', arriveTime: '00:50', departTime: '00:52', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Finch West', arriveTime: '00:55', departTime: '00:57', dwellMinutes: 2, isTerminus: false },
      { stationId: 'North York Centre', arriveTime: '01:00', departTime: '01:02', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Sheppard-Yonge', arriveTime: '01:05', departTime: '01:07', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Yonge-Park', arriveTime: '01:10', departTime: '01:12', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Lawrence', arriveTime: '01:15', departTime: '01:17', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Eglinton', arriveTime: '01:20', departTime: '01:22', dwellMinutes: 2, isTerminus: false },
      { stationId: 'St Clair', arriveTime: '01:25', departTime: '01:27', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Dundas', arriveTime: '01:30', departTime: '01:32', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Wellesley', arriveTime: '01:35', departTime: '01:37', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Bloor-Yonge', arriveTime: '01:40', departTime: '01:42', dwellMinutes: 3, isTerminus: false },
      { stationId: 'Shoppers World', arriveTime: '01:45', departTime: '01:47', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Leslie', arriveTime: '01:50', departTime: '01:52', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Don Mills', arriveTime: '01:55', departTime: '01:57', dwellMinutes: 2, isTerminus: false },
      { stationId: 'Victoria Park', arriveTime: '02:00', departTime: '02:00', dwellMinutes: 0, isTerminus: true }
    ],
    scoreMultiplier: 1.5,
    difficulty: 'hard'
  }
];
