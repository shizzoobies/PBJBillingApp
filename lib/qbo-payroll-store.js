import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isInternalAllocation, QboPayrollStoreError, qboPayrollPeriod } from './qbo-payroll-source.js'
import { isRealDate } from './payroll-week-checks.js'

export const QBO_PAYROLL_TABLES_SQL = `
  create table if not exists qbo_connection (
    singleton boolean primary key default true check (singleton),
    record jsonb not null
  );
  create table if not exists qbo_employee_map (
    realm_id text primary key,
    records jsonb not null check (jsonb_typeof(records) = 'array'),
    customer_records jsonb not null default '[]'::jsonb check (jsonb_typeof(customer_records) = 'array')
  );
  create table if not exists qbo_time_sync (
    realm_id text not null,
    period_start date not null,
    employee_id text not null,
    work_date date not null,
    client_id text not null default '',
    record jsonb not null,
    primary key (realm_id, period_start, employee_id, work_date, client_id)
  );
  alter table qbo_employee_map add column if not exists customer_records
    jsonb not null default '[]'::jsonb check (jsonb_typeof(customer_records) = 'array');
  alter table qbo_time_sync add column if not exists client_id text not null default '';
  do $qbo_ledger_upgrade$
  begin
    if exists (select 1 from pg_constraint where conrelid = 'qbo_time_sync'::regclass
               and contype = 'p' and cardinality(conkey) = 4) then
      alter table qbo_time_sync drop constraint qbo_time_sync_pkey;
      alter table qbo_time_sync add primary key (realm_id, period_start, employee_id, work_date, client_id);
    end if;
  end;
  $qbo_ledger_upgrade$
`

const LOCK_NAME = 'pbj:qbo-payroll'
const sortLedger = (a, b) => a.periodStart.localeCompare(b.periodStart)
  || a.employeeId.localeCompare(b.employeeId) || a.date.localeCompare(b.date)
  || (a.clientId ?? '').localeCompare(b.clientId ?? '')

function required(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new QboPayrollStoreError(400, 'A valid ' + label + ' is required.')
  }
  return value
}

function mappingRows(rows) {
  const userIds = new Set()
  return rows.map((row) => {
    const id = required(row.userId, 'workspace employee ID')
    required(row.qboEmployeeId, 'QuickBooks employee ID')
    if (userIds.has(id)) throw new QboPayrollStoreError(400, 'Each employee can have only one mapping.')
    userIds.add(id)
    return row
  }).sort((a, b) => a.userId.localeCompare(b.userId))
}

function customerMappingRows(rows) {
  const clientIds = new Set()
  return rows.map((row) => {
    const id = required(row.clientId, 'workspace client ID')
    required(row.qboCustomerId, 'QuickBooks customer ID')
    if (clientIds.has(id)) throw new QboPayrollStoreError(400, 'Each client can have only one mapping.')
    clientIds.add(id)
    return row
  }).sort((a, b) => a.clientId.localeCompare(b.clientId))
}

function legacyDayConflict() {
  return new QboPayrollStoreError(409, 'This employee and day already has an earlier QuickBooks payroll export that must be reconciled.')
}

// The empty key belongs to historical whole-day exports. A space cannot be a valid client ID.
const internalLedgerKey = ' '
const storedLedgerKey = (row) => [row.realmId, row.periodStart, row.employeeId, row.date,
  isInternalAllocation(row) ? internalLedgerKey : row.clientId ?? '']

function ledgerKey(row) {
  const period = qboPayrollPeriod(row.periodStart)
  if (!isRealDate(row.date) || row.date < period.start || row.date > period.end) {
    throw new QboPayrollStoreError(400, 'The work date must be in the pay period.')
  }
  required(row.realmId, 'QuickBooks company ID')
  required(row.employeeId, 'workspace employee ID')
  if (row.clientId !== undefined && !isInternalAllocation(row)) required(row.clientId, 'workspace client ID')
  return storedLedgerKey(row)
}

function sqlRepository(client, getSource) {
  return {
    getQboPayrollSource: (periodStart) => getSource(periodStart, client),
    async getConnection() {
      const { rows } = await client.query('select record from qbo_connection where singleton')
      return rows[0]?.record ?? null
    },
    async putConnection(record) {
      if (record === null) {
        await client.query('delete from qbo_connection where singleton')
      } else {
        required(record.realmId, 'QuickBooks company ID')
        await client.query(
          'insert into qbo_connection (singleton, record) values (true, $1::jsonb) on conflict (singleton) do update set record = excluded.record',
          [JSON.stringify(record)],
        )
      }
    },
    async listMappings(realmId) {
      const { rows } = await client.query('select records from qbo_employee_map where realm_id = $1',
        [required(realmId, 'QuickBooks company ID')])
      return rows[0]?.records ?? []
    },
    async replaceMappings(realmId, rows) {
      await client.query(
        'insert into qbo_employee_map (realm_id, records) values ($1, $2::jsonb) on conflict (realm_id) do update set records = excluded.records',
        [required(realmId, 'QuickBooks company ID'), JSON.stringify(mappingRows(rows))],
      )
    },
    async listCustomerMappings(realmId) {
      const { rows } = await client.query('select customer_records from qbo_employee_map where realm_id = $1',
        [required(realmId, 'QuickBooks company ID')])
      return rows[0]?.customer_records ?? []
    },
    async replaceCustomerMappings(realmId, rows) {
      await client.query(
        `insert into qbo_employee_map (realm_id, records, customer_records)
         values ($1, '[]'::jsonb, $2::jsonb)
         on conflict (realm_id) do update set customer_records = excluded.customer_records`,
        [required(realmId, 'QuickBooks company ID'), JSON.stringify(customerMappingRows(rows))],
      )
    },
    async listLedger(realmId, periodStart = null) {
      if (periodStart !== null) qboPayrollPeriod(periodStart)
      const { rows } = await client.query(
        'select record from qbo_time_sync where realm_id = $1 and ($2::date is null or period_start = $2::date)',
        [required(realmId, 'QuickBooks company ID'), periodStart],
      )
      return rows.map(({ record }) => record).sort(sortLedger)
    },
    async putLedger(row) {
      const { rowCount } = await client.query(`
        insert into qbo_time_sync (realm_id, period_start, employee_id, work_date, client_id, record)
        select $1, $2::date, $3, $4::date, $5, $6::jsonb
        where $5 = '' or not exists (
          select 1 from qbo_time_sync legacy
          where legacy.realm_id = $1 and legacy.period_start = $2::date
            and legacy.employee_id = $3 and legacy.work_date = $4::date and legacy.client_id = ''
            and (coalesce(legacy.record ->> 'providerId', '') <> ''
              or coalesce(legacy.record -> 'intent', 'null'::jsonb) <> 'null'::jsonb)
        )
        on conflict (realm_id, period_start, employee_id, work_date, client_id)
        do update set record = excluded.record
      `, [...ledgerKey(row), JSON.stringify(row)])
      if (rowCount === 0) throw legacyDayConflict()
    },
  }
}

/** Hold a session lock across operations, with each write independently committed. */
export async function withQboSqlLock(pool, work, getSource) {
  const client = await pool.connect()
  let acquired = false
  let releaseError
  // A checked-out pg client has no pool error listener. It can lose its
  // connection while the callback is waiting on the provider.
  const onError = (error) => { releaseError ??= error }
  client.on?.('error', onError)
  try {
    try {
      await client.query("set lock_timeout = '5s'")
      await client.query('select pg_advisory_lock(hashtext($1))', [LOCK_NAME])
      acquired = true
    } catch (error) {
      if (error?.code === '55P03') {
        throw new QboPayrollStoreError(409, 'Another QuickBooks operation is running. Try again shortly.')
      }
      throw error
    } finally {
      try {
        await client.query('reset lock_timeout')
      } catch (error) {
        releaseError = error
        throw error
      }
    }
    const result = await work(sqlRepository(client, getSource))
    if (releaseError) {
      throw new QboPayrollStoreError(503, 'The QuickBooks operation was interrupted. Refresh and try again.')
    }
    return result
  } finally {
    if (acquired && !releaseError) {
      try {
        await client.query('select pg_advisory_unlock(hashtext($1))', [LOCK_NAME])
      } catch (error) {
        releaseError = error
      }
    }
    client.removeListener?.('error', onError)
    client.release(releaseError)
  }
}

async function persist(path, state) {
  const temporary = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, JSON.stringify(state), { flag: 'wx', mode: 0o600 })
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/** The caller holds the whole-file queue slot until its work is done. */
export async function withQboFileLock(path, work, getSource) {
  let state
  try {
    state = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    state = { connection: null, mappings: [], ledger: [] }
  }
  let writes = Promise.resolve()
  const change = (derive) => {
    const write = writes.then(async () => {
      const next = derive(state)
      await persist(path, next)
      state = next
    })
    writes = write.catch(() => {})
    return write
  }
  const read = async (get) => {
    await writes
    return structuredClone(get(state))
  }
  const repo = {
    getQboPayrollSource: (periodStart) => getSource(periodStart, null),
    getConnection: () => read((v) => v.connection),
    async putConnection(record) {
      if (record !== null) required(record.realmId, 'QuickBooks company ID')
      const next = structuredClone(record)
      await change((v) => ({ ...v, connection: next }))
    },
    async listMappings(realmId) {
      required(realmId, 'QuickBooks company ID')
      return read((v) => v.mappings.find((item) => item.realmId === realmId)?.rows ?? [])
    },
    async replaceMappings(realmId, rows) {
      required(realmId, 'QuickBooks company ID')
      const next = structuredClone(mappingRows(rows))
      await change((v) => ({ ...v, mappings: [
        ...v.mappings.filter((item) => item.realmId !== realmId), { realmId, rows: next },
      ] }))
    },
    async listCustomerMappings(realmId) {
      required(realmId, 'QuickBooks company ID')
      return read((v) => (v.customerMappings ?? []).find((item) => item.realmId === realmId)?.rows ?? [])
    },
    async replaceCustomerMappings(realmId, rows) {
      required(realmId, 'QuickBooks company ID')
      const next = structuredClone(customerMappingRows(rows))
      await change((v) => ({ ...v, customerMappings: [
        ...(v.customerMappings ?? []).filter((item) => item.realmId !== realmId), { realmId, rows: next },
      ] }))
    },
    async listLedger(realmId, periodStart = null) {
      required(realmId, 'QuickBooks company ID')
      if (periodStart !== null) qboPayrollPeriod(periodStart)
      return read((v) => v.ledger.filter((row) => row.realmId === realmId && (!periodStart || row.periodStart === periodStart))
        .sort(sortLedger))
    },
    async putLedger(row) {
      const fields = ledgerKey(row)
      const key = JSON.stringify(fields)
      const legacy = JSON.stringify([...fields.slice(0, 4), ''])
      const next = structuredClone(row)
      await change((v) => {
        if (fields[4] !== '' && v.ledger.some((item) =>
          JSON.stringify(storedLedgerKey(item)) === legacy && (item.providerId || item.intent))) {
          throw legacyDayConflict()
        }
        return { ...v, ledger: [...v.ledger.filter((item) =>
          JSON.stringify(storedLedgerKey(item)) !== key), next] }
      })
    },
  }
  try {
    return await work(repo)
  } finally {
    await writes
  }
}
