rm -rf /data/local/tmp/cas; mkdir /data/local/tmp/cas; cp /apex/com.android.conscrypt/cacerts/* /data/local/tmp/cas/
mount | grep -q "tmpfs on /system/etc/security/cacerts" || mount -t tmpfs tmpfs /system/etc/security/cacerts
cp /data/local/tmp/cas/* /system/etc/security/cacerts/; cp /data/local/tmp/CAFILE /system/etc/security/cacerts/
chown root:root /system/etc/security/cacerts/*; chmod 644 /system/etc/security/cacerts/*; chcon u:object_r:system_file:s0 /system/etc/security/cacerts/*
for P in 1 $(pidof zygote64) $(pidof zygote); do nsenter --mount=/proc/$P/ns/mnt -- mount --bind /system/etc/security/cacerts /apex/com.android.conscrypt/cacerts; done
echo "ca count $(ls /apex/com.android.conscrypt/cacerts | wc -l)"
