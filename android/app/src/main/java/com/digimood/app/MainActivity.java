package com.digimood.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Register custom native plugins before the bridge loads
        registerPlugin(FileExportPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
