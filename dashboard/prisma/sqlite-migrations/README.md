# Horizon's old SQLite migrations (archived)

Horizon used SQLite until the move to one PostgreSQL database (schema `horizon`, see the main
README, "The database"). These migrations built that SQLite database; Prisma no longer reads
them. The PostgreSQL schema starts from `prisma/migrations/0001_init`, which creates the same
tables as these migrations together.
