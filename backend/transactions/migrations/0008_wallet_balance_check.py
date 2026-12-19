from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('transactions', '0007_sellercontactaccess'),
    ]

    operations = [
        migrations.AddConstraint(
            model_name='wallet',
            constraint=models.CheckConstraint(
                condition=models.Q(balance__gte=0),
                name='wallet_balance_non_negative',
            ),
        ),
    ]
