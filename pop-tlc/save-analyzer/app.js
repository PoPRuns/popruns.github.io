import initialData from "./data.js";
import { createAnalyzer } from "/static/js/save-analyzer.js";

const analyzer = createAnalyzer(initialData, {
    // Soma flower items show whether they grant a petal or a whole flower
    createItemIcon(value) {
        if (!value.quantity) return null;
        const flowerImg = document.createElement('img');
        flowerImg.src = value.quantity === 4 ? 'full_flower.svg' : 'single_flower.svg';
        flowerImg.width = 20;
        return flowerImg;
    }
});

function processJson(jsonObj) {
    const sceneList = jsonObj.m_list;
    const gameManagerFrames = sceneList.find(obj => obj.m_sceneName === "GameManager").m_entities[0].m_frames;
    const questInfoList = gameManagerFrames.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.QuestSaveDataFrame").m_Data;
    const lootInfoList = gameManagerFrames.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.LootRecorder+LootSaveDataFrame").m_data.m_data;

    const challengeSaveData = gameManagerFrames.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.ChallengeManagerSaveDataFrame")
    const divineTrialList = challengeSaveData.m_archstoneGUID;
    const divineTrialSaveData = challengeSaveData.m_archstoneSaveData;

    const entityManager = sceneList.find(obj => obj.m_sceneName === "EntitiesManager");
    const progressionData = entityManager.m_entities[0].m_frames[0].m_dataList.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.PlayerProgressionSubComponent+PlayerProgressionSaveData")?.m_progression;
    const unlockedAbilities = progressionData.m_playerAbilitiesProgressionData.m_unlockedAbilities;
    const unlockedAmulets = progressionData.m_playerStoneOfKnowledgeProgressionData.m_unlockedStoneOfKnowledges;
    const amuletLevels = progressionData.m_playerStoneOfKnowledgeProgressionData.m_stoneLevels;
    const unlockedSkins = progressionData.m_playerSkinProgressionData.m_unlockedSkins.map(obj => obj.m_skin);
    const inventoryProgressionData = progressionData.m_playerInventoryProgressionData;
    const inventoryData = inventoryProgressionData.m_inventory;
    const inventoryList = inventoryData.map(obj => obj.m_itemType);

    const mapSaveData = entityManager.m_entities[0].m_frames[0].m_dataList.find(obj => obj && obj["@type"] === "Alkawa.Gameplay.PlayerMapSubComponent+PlayerMapSaveData");
    const unlockedLevels = mapSaveData.m_uncoveredLevels.map(obj => obj.key);

    analyzer.reset();
    const updateSectionData = analyzer.updateSection;

    function checkQuestCompletion(GUID) {
        const questInfo = questInfoList.find(obj => obj.m_GUID === GUID);
        const questState = questInfo?.m_questElementsFlatList.find(obj => obj["@type"] === "Alkawa.Gameplay.QuestSaveData")?.m_currentState;
        return (questState === "Ended");
    }

    function checkAndUpdateAmuletCompletion(amulet, amuletProps) {
        if (unlockedAmulets.includes(amulet)) {
            amuletProps.level = amuletLevels[unlockedAmulets.indexOf(amulet)];
            return true;
        }
        return false;
    }

    function getObjectFromGUID(item) {
        const [sceneGUID, objectGUID] = item.split("_").map(id => parseInt(id.substring(1)));
        const sceneObj = sceneList.find(obj => obj.m_sceneGUID === sceneGUID);
        const objectObj = (sceneObj?.m_entities ?? []).find(obj => obj.m_objectGUID === objectGUID);
        return objectObj
    }

    function checkChestPickedFromScene(item, itemType) {
        const objectObj = getObjectFromGUID(item);
        const inventorySaveObj = ((objectObj?.m_frames ?? [null])[0]?.m_dataList ?? []).find(obj => obj && obj["@type"] === "Alkawa.Gameplay.InventorySubComponent+InventoryStateInfoSaveData");
        const doesItemExist = (inventorySaveObj?.m_inventoryStateInfoData?.m_items ?? []).find(obj => obj.m_itemType === itemType)?.m_itemAmount;
        return (objectObj !== undefined && !doesItemExist);
    }

    function checkIEPickedFromScene(item) {
        const objectObj = getObjectFromGUID(item);
        const IESaveObj = ((objectObj?.m_frames ?? [null])[0]?.m_dataList ?? []).find(obj => obj && obj["@type"] === "Alkawa.Gameplay.InteractiveElementActionSubComponent+IEASaveData");
        const IEInteracted = (IESaveObj?.m_logicsData ?? []).find(obj => obj["@type"] === "Alkawa.Gameplay.InteractiveElementLogicBase+IELBSaveData")?.m_stateinfoSaveData?.m_alreadyInteracted;
        return (IESaveObj !== undefined && IEInteracted);
    }

    function checkProphecyLootPicked(item) {
        const [itemType, jarCount] = item.split("__");
        const inventoryJars = inventoryData.find(obj => obj.m_itemType === "QuestItem_FrescoElement")?.m_itemAmount ?? 0;
        const collectedJars = inventoryProgressionData.m_itemLootCount.find(obj => obj.key === "QuestItem_FrescoElement")?.value ?? 0;
        const depositedJars = collectedJars - inventoryJars;
        const doesLootExist = lootInfoList.find(obj => obj.m_type === itemType);
        return (depositedJars >= jarCount && !doesLootExist);
    }

    function checkBossLootPicked(item) {
        const [questlootGUID, sceneGUID, itemType] = item.split("_");
        const questInfo = questInfoList.find(obj => obj.m_GUID === questlootGUID);
        const questState = questInfo?.m_questElementsFlatList.find(obj => obj["@type"] === "Alkawa.Gameplay.QuestSaveData")?.m_currentState;
        const questDone = (questState === "Ended");
        const doesLootExist = lootInfoList.find(obj => obj.m_sceneGUID.toString() === sceneGUID && obj.m_type === itemType);
        return (questDone && !doesLootExist);
    }

    function checkEnemyLootPicked(item) {
        const [sceneGUID, objectGUID, itemType] = item.split("_");
        const objectObj = getObjectFromGUID(`S${sceneGUID}_O${objectGUID}`);
        const subComponentObj = ((objectObj?.m_frames ?? [null])[0]?.m_dataList ?? []).find(obj => obj && obj["@type"] === "Alkawa.Gameplay.GameplayElementActionSubComponent+GameplayElementActionSaveData");
        const waveCleared = (subComponentObj?.m_data ?? []).find(obj => obj["@type"] === "Alkawa.Gameplay.GameplayElementActionLogic_WaveSpawner+WaveSpawnerActionSaveData")?.m_IsWaveCleared;
        const doesLootExist = lootInfoList.find(obj => obj.m_objectGUID.toString() === objectGUID && obj.m_type === itemType);
        return (subComponentObj !== undefined && waveCleared && !doesLootExist);
    }

    updateSectionData("Base - 100%", "Main Quests", (15 / 4), (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("Base - 100%", "Side Quests", (20 / 9), (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("Base - 100%", "Location Discovery", (1 / 3), (location, _) => {
        const locationId = parseInt(location.replace("Level_", ""));
        return unlockedLevels.includes(locationId);
    });

    updateSectionData("Base - 100%", "Abilities", (1 / 2), (ability, _) => {
        return unlockedAbilities.includes(ability);
    });

    updateSectionData("Base - 100%", "Athra Surges", (1 / 2), (surge, _) => {
        return unlockedAbilities.includes(surge);
    });

    updateSectionData("Base - 100%", "Amulets", (5 / 98), (amulet, amuletProps) => {
        return checkAndUpdateAmuletCompletion(amulet, amuletProps);
    });

    updateSectionData("Base - 100%", "Amulet Holders", (5 / 9), (holder, _) => {
        if (holder.startsWith("Prophecy_")) {
            return checkProphecyLootPicked(holder.slice(9));
        }
        return checkChestPickedFromScene(holder, "SeedOfKnowledge");
    });

    updateSectionData("Base - 100%", "Equipment Upgrades", (5 / 6), (upgrade, _) => {
        return inventoryList.includes(upgrade);
    });

    updateSectionData("Base - 100%", "Soma Flowers", (5 / 48), (petal, _) => {
        if (petal.startsWith("S")) {
            return checkChestPickedFromScene(petal, "HaomaFragment");
        }
        else if (petal.startsWith("IE_")) {
            return checkIEPickedFromScene(petal.slice(3));
        }
        else if (petal.startsWith("BossLoot_")) {
            return checkBossLootPicked(petal.slice(9));
        }
        else if (petal.startsWith("Prophecy_")) {
            return checkProphecyLootPicked(petal.slice(9));
        }
        else if (petal.startsWith("EnemyLoot_")) {
            return checkEnemyLootPicked(petal.slice(10));
        }
        return false;
    });

    updateSectionData("Base - 100%", "Memory Shards", (5 / 6), (shard, _) => {
        if (shard === "Special_VisionAbility") {
            return inventoryList.includes("GearUpgrade_VisionPackShop1");
        }
        return checkChestPickedFromScene(shard, "GearUpgrade_VisionPackChest");
    });

    updateSectionData("Base - 100%", "Skins", 1, (skin, _) => {
        return unlockedSkins.includes(skin);
    });

    updateSectionData("Base - 100%", "Lore Items", (5 / 57), (loreItem, _) => {
        return inventoryList.includes(loreItem);
    });

    updateSectionData("Divine Trials - 4%", "Trials", (7 / 44), (trial, _) => {
        return divineTrialSaveData[divineTrialList.indexOf(trial)].m_challengeState === "Done";
    });

    updateSectionData("Divine Trials - 4%", "Quest", (1 / 2), (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("Mask of Darkness - 9%", "Side Quests", 1, (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("Mask of Darkness - 9%", "Amulets", (1 / 2), (amulet, amuletProps) => {
        return checkAndUpdateAmuletCompletion(amulet, amuletProps);
    });

    updateSectionData("Mask of Darkness - 9%", "Additional Potions", (1 / 2), (potion, _) => {
        return inventoryList.includes(potion);
    });

    updateSectionData("Mask of Darkness - 9%", "Soma Flowers", (1 / 2), (flower, _) => {
        return inventoryList.includes(flower);
    });

    updateSectionData("Mask of Darkness - 9%", "Memory Fragments", (3 / 20), (fragment, _) => {
        return inventoryList.includes(fragment);
    });

    updateSectionData("Mask of Darkness - 9%", "Artaban", (1 / 2), (book, _) => {
        return inventoryList.includes(book);
    });

    updateSectionData("Essentials %", "Bosses", 0, (quest, _) => {
        const questInfo = questInfoList.find(obj => obj.m_GUID === quest);
        const questState = questInfo?.m_questElementsFlatList.find(obj => obj["@type"] === "Alkawa.Gameplay.QuestSaveData")?.m_currentState;
        return (questState === "Ended");
    });

    updateSectionData("Essentials %", "Azure Damascus Ingots", 0, (ingot, _) => {
        return checkIEPickedFromScene(ingot.slice(3));
    });

    updateSectionData("No %", "Main Quests", 0, (quest, _) => {
        return checkQuestCompletion(quest);
    });

    updateSectionData("No %", "Amulets", 0, (amulet, amuletProps) => {
        return checkAndUpdateAmuletCompletion(amulet, amuletProps);
    });

    updateSectionData("No %", "Skins", 0, (skin, _) => {
        return unlockedSkins.includes(skin);
    });

    analyzer.render("Base - 100%");
}

function handleChangeSaveFile(e) {
    const files = e.target.files;
    var lastSavedFolderFile = null;
    var popSaveGameFile = null;

    Array.from(files).forEach(file => {
        if (file.name === "lastSavedFolder.txt") {
            lastSavedFolderFile = file;
        }
    });

    if (lastSavedFolderFile) {
        const reader = new FileReader();
        reader.onload = function (e) {
            const saveFilePartial = `Save_${e.target.result.trim()}/PopSaveGameSlot`;
            Array.from(files).forEach(file => {
                if (file.webkitRelativePath.includes(saveFilePartial)) {
                    popSaveGameFile = file;
                }
            });
            if (popSaveGameFile) {
                const saveFileReader = new FileReader();
                saveFileReader.onload = function (event) {
                    const data = event.target.result;
                    if (data.byteLength <= 1074) {
                        console.error("File is too short to delete specified bytes.");
                        return;
                    }
                    const newData = new Blob([data.slice(1074)], { type: 'application/gzip' });
                    const ds = new DecompressionStream("gzip");
                    const decompressedStream = newData.stream().pipeThrough(ds);

                    (async function () {
                        try {
                            const text = await new Response(decompressedStream).text();
                            const jsonObj = JSON.parse(text.substring(text.indexOf('{"m_list')).replaceAll("Infinity", "null"));
                            console.info("Decoded JSON:", jsonObj);
                            processJson(jsonObj);
                        } catch (error) {
                            console.error("Error reading file stream:", error);
                        }
                    })();
                };
                saveFileReader.readAsArrayBuffer(popSaveGameFile);
            }
            else {
                console.error(`${saveFilePartial} not found in the selected folder.`);
            }
        };
        reader.readAsText(lastSavedFolderFile);
    } else {
        console.error("lastSavedFolder.txt not found in the selected folder.");
    }
}
window.handleChangeSaveFile = handleChangeSaveFile;

analyzer.render("Base - 100%");
