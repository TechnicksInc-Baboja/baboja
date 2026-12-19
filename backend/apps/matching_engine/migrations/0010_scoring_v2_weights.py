from decimal import Decimal

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('matching_engine', '0009_buyer_matching_status'),
    ]

    operations = [
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_trust',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.12'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_feedback',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.12'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_delivery',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.12'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_response',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.12'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_subscription',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.12'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_category_fit',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.00'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_location',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.00'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_budget',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.00'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_completion',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.00'), max_digits=3),
        ),
        migrations.AddField(
            model_name='matchingconfig',
            name='weight_workload',
            field=models.DecimalField(decimal_places=2, default=Decimal('0.00'), max_digits=3),
        ),
    ]
