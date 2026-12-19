from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('transactions', '0008_wallet_balance_check'),
    ]

    operations = [
        migrations.AddField(
            model_name='transaction',
            name='mobile_return_url',
            field=models.CharField(blank=True, default='', max_length=500),
        ),
    ]
