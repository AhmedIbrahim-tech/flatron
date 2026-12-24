using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using __PASCAL_NAME__.Application.Abstractions.Persistence;
using __PASCAL_NAME__.Domain.Common;

namespace __PASCAL_NAME__.Infrastructure.Persistence;

public class ApplicationDbContext : DbContext, IApplicationDbContext
{
    public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
        : base(options)
    {
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(ApplicationDbContext).Assembly);
        ApplySoftDeleteQueryFilters(modelBuilder);
        ApplyRowVersionConvention(modelBuilder);
        base.OnModelCreating(modelBuilder);
    }

    /// <summary>
    /// SQL Server generates rowversion values itself. Every other provider stores a plain
    /// concurrency token that this context stamps on each write.
    /// </summary>
    private bool DatabaseGeneratesRowVersion =>
        Database.ProviderName == "Microsoft.EntityFrameworkCore.SqlServer";

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        ApplyAuditInfo();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(
        bool acceptAllChangesOnSuccess,
        CancellationToken cancellationToken = default)
    {
        ApplyAuditInfo();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void ApplyAuditInfo()
    {
        var utcNow = DateTime.UtcNow;
        var stampRowVersion = !DatabaseGeneratesRowVersion;

        foreach (var entry in ChangeTracker.Entries<BaseEntity>())
        {
            if (stampRowVersion && entry.State is (EntityState.Added or EntityState.Modified))
            {
                entry.Entity.RowVersion = Guid.NewGuid().ToByteArray();
            }

            switch (entry.State)
            {
                case EntityState.Added:
                    entry.Entity.CreatedAtUtc = utcNow;
                    entry.Entity.IsDeleted = false;
                    entry.Entity.DeletedAtUtc = null;
                    break;
                case EntityState.Modified:
                    entry.Entity.UpdatedAtUtc = utcNow;
                    break;
                case EntityState.Deleted:
                    break;
            }
        }
    }

    private static void ApplySoftDeleteQueryFilters(ModelBuilder modelBuilder)
    {
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            if (!typeof(BaseEntity).IsAssignableFrom(entityType.ClrType))
            {
                continue;
            }

            var parameter = Expression.Parameter(entityType.ClrType, "entity");
            var property = Expression.Property(parameter, nameof(BaseEntity.IsDeleted));
            var filter = Expression.Lambda(Expression.Equal(property, Expression.Constant(false)), parameter);
            modelBuilder.Entity(entityType.ClrType).HasQueryFilter(filter);
        }
    }

    private void ApplyRowVersionConvention(ModelBuilder modelBuilder)
    {
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            if (!typeof(BaseEntity).IsAssignableFrom(entityType.ClrType))
            {
                continue;
            }

            var rowVersion = modelBuilder
                .Entity(entityType.ClrType)
                .Property(nameof(BaseEntity.RowVersion));

            if (DatabaseGeneratesRowVersion)
            {
                rowVersion.IsRowVersion();
            }
            else
            {
                rowVersion.IsRequired().IsConcurrencyToken();
            }
        }
    }
}
