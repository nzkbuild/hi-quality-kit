# Scale ladder

Start at rung 1. Climb one rung at a time, only when a real measurement shows the rung's signal.

| Rung | Signal | Add | Plain meaning |
|---|---|---|---|
| 1 | Starting out | **Monolith:** one application, one database, with indexes, backups and monitoring | Everything in one place; carries most business apps for life |
| 2 | Some pages or reports are slow | **Indexes, better queries, pagination** | The database finds rows without reading the whole table; fetch less at a time |
| 3 | The same heavy data is read again and again | **Caching** (for example Redis) and a **CDN** for images and static files | Keep a ready copy of an answer; serve files from near the user |
| 4 | Requests are slow because they do long work | **Background jobs and queues** | Reply at once; finish heavy work behind the scenes |
| 5 | The app server is saturated | **Horizontal scaling:** several app servers behind a load balancer | More copies of the app share traffic; the app keeps no state in its own memory |
| 6 | The database is busy mostly with reads | **Read replicas** and **connection pooling** | Read-only database copies answer queries; connections are reused |
| 7 | A few tables are enormous | **Partitioning** and **archiving** | Split one table by date or company inside the same database; move old data out |
| 8 | One database can no longer take the writes | **Sharding** | Data spread over several databases by a key (customer, region); cross-shard queries become hard. Very large scale only |
| 9 | Many teams must release and scale independently | **Separate services**, event streams | Independently deployed parts over the network; solves an organization problem at a large operations cost |

Frappe and ERPNext are a monolith on MariaDB with Redis and background workers built in: use rungs 2–7 only (indexes, caching, background jobs, more workers, archiving).
