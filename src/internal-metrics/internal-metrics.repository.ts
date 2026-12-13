import { Injectable } from '@nestjs/common';
import { PrismaService } from '../db/prisma.service.js';

export type MetricsCounts = {
  created: number;
  confirmed: number;
  pending: number;
  medianMinutes: number | null;
  votingInProgress: number;
  voters: number;
  ballots: number;
};

export type MetricsReport = {
  refreshedAt: Date;
  total: MetricsCounts;
  days: (MetricsCounts & { date: string })[];
};

type MetricsRow = MetricsCounts & { date: string | null; refreshedAt: Date };

@Injectable()
export class InternalMetricsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async read(startDate: string, endDate: string): Promise<MetricsReport> {
    const [totalRow, ...dayRows] = await this.prisma.$queryRaw<MetricsRow[]>`
      WITH bounds AS (
        SELECT ${startDate}::date AS start_date, ${endDate}::date AS end_date,
               statement_timestamp() AS refreshed_at
      ),
      dates AS (
        SELECT NULL::date AS creation_date
        UNION ALL
        SELECT start_date + day_offset
        FROM bounds
        CROSS JOIN LATERAL generate_series(0, end_date - start_date) AS days(day_offset)
      ),
      meetings AS (
        SELECT m.id, m.created_at,
               (m.created_at AT TIME ZONE 'Asia/Seoul')::date AS creation_date,
               m.confirmed_at <= bounds.refreshed_at AS confirmed,
               m.ended_at <= bounds.refreshed_at AS ended,
               m.voting_started_at <= bounds.refreshed_at AS voting_started,
               m.voting_ended_at <= bounds.refreshed_at AS voting_closed,
               m.confirmed_at, m.voting_participant_profile_ids
        FROM meeting AS m
        CROSS JOIN bounds
        WHERE m.created_at >= (bounds.start_date::timestamp AT TIME ZONE 'Asia/Seoul')
          AND m.created_at < ((bounds.end_date + 1)::timestamp AT TIME ZONE 'Asia/Seoul')
          AND m.created_at <= bounds.refreshed_at
      ),
      counts AS (
        SELECT meetings.creation_date,
               count(*)::int AS created,
               (count(*) FILTER (WHERE confirmed))::int AS confirmed,
               (count(*) FILTER (WHERE confirmed IS NOT TRUE AND ended IS NOT TRUE))::int AS pending,
               percentile_cont(0.5) WITHIN GROUP (
                 ORDER BY extract(epoch FROM (confirmed_at - created_at)) / 60
               ) FILTER (WHERE confirmed) AS median_minutes,
               (count(*) FILTER (
                 WHERE voting_started AND voting_closed IS NOT TRUE
               ))::int AS voting_in_progress,
               (sum(cardinality(voting_participant_profile_ids)) FILTER (
                 WHERE voting_closed
               ))::int AS voters,
               sum(ballots.submitted_count)::int AS ballots
        FROM meetings
        LEFT JOIN LATERAL (
          SELECT count(*) AS submitted_count
          FROM meeting_ballot AS b
          WHERE meetings.voting_closed
            AND b.meeting_id = meetings.id
            AND b.profile_id = ANY(meetings.voting_participant_profile_ids)
        ) AS ballots ON true
        GROUP BY GROUPING SETS ((meetings.creation_date), ())
      )
      SELECT to_char(dates.creation_date, 'YYYY-MM-DD') AS date,
             bounds.refreshed_at AS "refreshedAt",
             coalesce(counts.created, 0) AS created,
             coalesce(counts.confirmed, 0) AS confirmed,
             coalesce(counts.pending, 0) AS pending,
             counts.median_minutes AS "medianMinutes",
             coalesce(counts.voting_in_progress, 0) AS "votingInProgress",
             coalesce(counts.voters, 0) AS voters,
             coalesce(counts.ballots, 0) AS ballots
      FROM dates
      CROSS JOIN bounds
      LEFT JOIN counts ON counts.creation_date IS NOT DISTINCT FROM dates.creation_date
      ORDER BY dates.creation_date NULLS FIRST
    `;
    const { refreshedAt, date: _totalDate, ...total } = totalRow;
    const days = dayRows.map(
      ({ date, refreshedAt: _refreshedAt, ...counts }) => ({
        date: date!,
        ...counts,
      }),
    );
    return { refreshedAt, total, days };
  }
}
