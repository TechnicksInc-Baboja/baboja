from django.db import migrations, models
import django.db.models.deletion


def backfill_conversation_data(apps, schema_editor):
    Conversation = apps.get_model("messaging", "Conversation")
    for c in Conversation.objects.select_related("order__buyer", "order__seller", "order__buyer_request").iterator():
        c.buyer_id = c.order.buyer_id
        c.seller_id = c.order.seller_id
        c.buyer_request_id = c.order.buyer_request_id
        c.status = "active"
        c.save(update_fields=("buyer_id", "seller_id", "buyer_request_id", "status"))


class Migration(migrations.Migration):

    dependencies = [
        ("messaging", "0001_initial"),
        ("marketplace", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="conversation",
            name="buyer",
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="conversations_as_buyer", to="accounts.user", null=True),
        ),
        migrations.AddField(
            model_name="conversation",
            name="seller",
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="conversations_as_seller", to="accounts.user", null=True),
        ),
        migrations.AddField(
            model_name="conversation",
            name="buyer_request",
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="conversations", to="marketplace.buyerrequest", null=True),
        ),
        migrations.AddField(
            model_name="conversation",
            name="status",
            field=models.CharField(choices=[("pending", "Pending"), ("active", "Active"), ("rejected", "Rejected")], default="pending", max_length=20),
        ),
        migrations.AlterField(
            model_name="conversation",
            name="order",
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name="conversation", to="marketplace.order"),
        ),
        migrations.RunPython(backfill_conversation_data, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name="conversation",
            name="participants",
        ),
        migrations.AlterField(
            model_name="conversation",
            name="buyer",
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="conversations_as_buyer", to="accounts.user"),
        ),
        migrations.AlterField(
            model_name="conversation",
            name="seller",
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="conversations_as_seller", to="accounts.user"),
        ),
        migrations.AlterField(
            model_name="conversation",
            name="buyer_request",
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="conversations", to="marketplace.buyerrequest"),
        ),
        migrations.AddField(
            model_name="message",
            name="attachment",
            field=models.FileField(blank=True, null=True, upload_to="message_attachments/"),
        ),
        migrations.RemoveField(
            model_name="message",
            name="is_read",
        ),
        migrations.AddConstraint(
            model_name="conversation",
            constraint=models.UniqueConstraint(fields=("seller", "buyer_request"), name="unique_conversation_per_seller_request"),
        ),
    ]
