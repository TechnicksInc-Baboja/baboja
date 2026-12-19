from django.core.validators import MinValueValidator
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('marketplace', '0028_buyerreview'),
        ('accounts', '0012_migrate_existing_staff'),
    ]

    operations = [
        migrations.AddField(
            model_name='sellerprofile',
            name='location',
            field=models.CharField(blank=True, help_text="Business location, e.g. 'Lagos, Nigeria'", max_length=150),
        ),
        migrations.AddField(
            model_name='sellerprofile',
            name='delivery_coverage',
            field=models.CharField(blank=True, help_text="Comma-separated areas served, e.g. 'Lagos, Ibadan, Nationwide'", max_length=500),
        ),
        migrations.AddField(
            model_name='sellerprofile',
            name='specializations',
            field=models.ManyToManyField(blank=True, help_text='Product/service categories this seller actively supplies', related_name='specialist_sellers', to='marketplace.category'),
        ),
        migrations.AddField(
            model_name='sellerprofile',
            name='max_concurrent_orders',
            field=models.PositiveIntegerField(blank=True, help_text='Maximum simultaneous orders; leave empty for unlimited', null=True, validators=[MinValueValidator(1)]),
        ),
        migrations.AddField(
            model_name='sellerprofile',
            name='is_accepting_orders',
            field=models.BooleanField(default=True, help_text='Turn off to be excluded from new order matching'),
        ),
    ]
